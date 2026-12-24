import 'dart:convert';

import 'package:http/http.dart' as http;

import 'api_error.dart';
import 'models.dart';
import 'server_clock.dart';
import 'session.dart';

class Api {
  Api({
    required this.base,
    required this.session,
    required this.clock,
    http.Client? client,
    this.timeout = const Duration(seconds: 15),
  }) : _client = client ?? http.Client();

  final Uri base;
  final Session session;
  final ServerClock clock;
  final Duration timeout;
  final http.Client _client;
  Future<Fan>? _fan;
  // Counts the guests given up, and holds the request for the next one.
  int _given = 0;
  Future<void>? _renewal;

  // Two calls before the cookie exists would make two guests, and the second wins.
  Future<Fan> ensureFan() => _fan ??= _createFan();

  Future<Fan> _createFan() async {
    try {
      return Fan.fromJson(await _call('POST', '/fans/me') as Json);
    } on ApiFailure {
      _fan = null;
      rethrow;
    }
  }

  /// The show on sale now. The weekly rollover replaces it, so ask each time.
  Future<String> demoShowId() async =>
      (await _call('GET', '/shows/demo') as Json)['id'] as String;

  Future<Show> getShow(String id) async =>
      Show.fromJson(await _call('GET', '/shows/$id') as Json);

  Future<SeatSnapshot> getSeats(String id) async =>
      SeatSnapshot.fromJson(await _call('GET', '/shows/$id/seats') as Json);

  Future<void> joinQueue(String showId) => _call('POST', '/queue/$showId/join');

  Future<QueueMe> queueMe(String showId) async =>
      QueueMe.fromJson(await _call('GET', '/queue/$showId/me') as Json);

  Future<Hold> takeHold(
    String showId,
    List<String> seatIds,
    String pass,
  ) async => Hold.fromJson(
    await _call(
          'POST',
          '/shows/$showId/holds',
          body: {'seatIds': seatIds},
          headers: {'x-admission': pass},
        )
        as Json,
  );

  Future<Hold?> myHold(String showId) async {
    try {
      return Hold.fromJson(
        await _call('GET', '/holds/mine', query: {'show': showId}) as Json,
      );
    } on ApiError catch (e) {
      if (e.status == 404) return null;
      rethrow;
    }
  }

  Future<void> releaseHold(String holdId) => _call('DELETE', '/holds/$holdId');

  Future<Payment> pay(String holdId) async =>
      Payment.fromJson(await _call('POST', '/holds/$holdId/pay') as Json);

  Future<void> confirmed(String holdId) =>
      _call('POST', '/holds/$holdId/confirmed');

  /// Local development only, where the API pays humans through its stub.
  Future<void> stubAuthorize(String clientSecret) {
    final intent = clientSecret.split('_secret').first;
    return _call('POST', '/stub/intents/$intent/authorize');
  }

  /// Everything the server holds about this guest, as the JSON it sent.
  Future<String> exportMe() async =>
      utf8.decode((await _asGuest('GET', '/fans/me/export')).bodyBytes);

  Future<void> deleteMe() async {
    try {
      await _asGuest('DELETE', '/fans/me');
    } on ApiError catch (e) {
      if (e.status == 401) await _forget();
      rethrow;
    }
    await _forget();
  }

  // Asks as the guest there is. Making one just to read or delete it would be wrong.
  Future<http.Response> _asGuest(String method, String path) async {
    await _renewal;
    if ((await session.headers()).isEmpty) throw const ApiError(401);
    final response = await _request(method, path);
    _read(response);
    return response;
  }

  Future<void> _forget() {
    _given++;
    _fan = null;
    return session.forget();
  }

  Future<List<Ticket>> myTickets(String showId) async {
    final list =
        await _call('GET', '/tickets/mine', query: {'show': showId}) as List;
    return [for (final t in list) Ticket.fromJson(t as Json)];
  }

  // The guest cookie lasts a day, so a 401 means it is time for a new guest.
  Future<Object?> _call(
    String method,
    String path, {
    Map<String, String>? query,
    Object? body,
    Map<String, String> headers = const {},
  }) async {
    Future<Object?> send() =>
        _send(method, path, query: query, body: body, headers: headers);
    if (path == '/fans/me') return send();
    // Sent now, it would still carry the old cookie.
    await _renewal;
    final given = _given;
    try {
      return await send();
    } on ApiError catch (e) {
      if (e.status != 401) rethrow;
    }
    // Only the first call to find out gives the guest up.
    if (given == _given) {
      _given++;
      _fan = null;
      _renewal = ensureFan()
          .then<void>((_) {}, onError: (_) {})
          .whenComplete(() => _renewal = null);
    }
    await ensureFan();
    return send();
  }

  Future<Object?> _send(
    String method,
    String path, {
    Map<String, String>? query,
    Object? body,
    Map<String, String> headers = const {},
  }) async => _read(
    await _request(method, path, query: query, body: body, headers: headers),
  );

  Future<http.Response> _request(
    String method,
    String path, {
    Map<String, String>? query,
    Object? body,
    Map<String, String> headers = const {},
  }) async {
    final request = http.Request(
      method,
      base.replace(path: path, queryParameters: query),
    );
    request.headers.addAll({...await session.headers(), ...headers});
    if (body != null) {
      request.headers['content-type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    final http.Response response;
    try {
      response = await _client
          .send(request)
          .then(http.Response.fromStream)
          .timeout(timeout);
    } on Exception catch (e) {
      throw NetworkFailure(e);
    }
    clock.observe(response.headers['date']);
    await session.absorb(response.headers);
    return response;
  }

  Object? _read(http.Response response) {
    final ok = response.statusCode < 300;
    Object? data;
    try {
      // The API sends UTF-8 and does not always say so.
      final text = utf8.decode(response.bodyBytes);
      data = text.isEmpty ? null : jsonDecode(text);
    } on FormatException catch (e) {
      if (ok) throw NetworkFailure(e);
    }
    if (ok) {
      // Every 200 from this API has a body; an empty one comes from something in between.
      if (data == null && response.statusCode == 200) {
        throw const NetworkFailure('empty answer');
      }
      return data;
    }
    final error = data is Json ? data : const <String, dynamic>{};
    throw ApiError(
      response.statusCode,
      code: ApiCode.parse(error['error']),
      seatIds: (error['seatIds'] as List?)?.cast<String>() ?? const [],
      holdId: error['holdId'] as String?,
    );
  }
}
