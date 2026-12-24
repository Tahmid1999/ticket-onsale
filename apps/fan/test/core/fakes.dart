import 'dart:async';
import 'dart:convert';

import 'package:fan/core/api.dart';
import 'package:fan/core/live_socket.dart';
import 'package:fan/core/server_clock.dart';
import 'package:fan/core/session.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

class MemoryStore implements SecretStore {
  final values = <String, String>{};

  @override
  Future<String?> read(String key) async => values[key];

  @override
  Future<void> write(String key, String value) async => values[key] = value;

  @override
  Future<void> delete(String key) async => values.remove(key);
}

typedef Reply = FutureOr<http.Response> Function(http.Request request);

/// Answers by `METHOD /path`; a route that was never set up is a network error.
class FakeServer {
  final routes = <String, Reply>{};
  final requests = <http.Request>[];
  bool offline = false;

  FakeServer() {
    on('POST /fans/me', {'id': 'fan-1', 'displayName': 'Guest 0001'});
  }

  void on(String route, Object? body, {int status = 200}) {
    routes[route] = (_) => reply(body, status: status);
  }

  void fail(String route, int status, [String? error]) =>
      on(route, {'statusCode': status, 'error': ?error}, status: status);

  int count(String route) =>
      requests.where((r) => '${r.method} ${r.url.path}' == route).length;

  Api api({ServerClock? clock, SecretStore? store}) => Api(
    base: Uri.parse('http://api.test'),
    session: Session(store ?? MemoryStore()),
    clock: clock ?? ServerClock(),
    client: MockClient((request) async {
      requests.add(request);
      final route = routes['${request.method} ${request.url.path}'];
      if (offline || route == null) throw http.ClientException('offline');
      return route(request);
    }),
  );
}

http.Response reply(
  Object? body, {
  int status = 200,
  Map<String, String> headers = const {},
}) => http.Response(
  body == null ? '' : jsonEncode(body),
  status,
  headers: headers,
);

class FakeLiveSocket implements LiveSocket {
  final _events = StreamController<LiveEvent>.broadcast(sync: true);
  final watched = <String>[];

  @override
  Stream<LiveEvent> get events => _events.stream;

  void push(LiveEvent event) => _events.add(event);

  @override
  void watch(String showId) => watched.add(showId);

  @override
  void dispose() => _events.close();
}

/// A pass with the claims the app reads; the signature is never checked here.
String passFor(String showId, DateTime expires) {
  final claims = {
    'sub': 'fan-1',
    'show': showId,
    'exp': expires.millisecondsSinceEpoch ~/ 1000,
  };
  final body = base64Url.encode(utf8.encode(jsonEncode(claims)));
  return 'head.${body.replaceAll('=', '')}.sig';
}

Map<String, Object?> holdJson({
  String status = 'held',
  DateTime? heldUntil,
  DateTime? payingUntil,
}) => {
  'holdId': 'h1',
  'seatIds': ['s1', 's2'],
  'status': status,
  'heldUntil': heldUntil?.toIso8601String(),
  'payingUntil': payingUntil?.toIso8601String(),
};

Map<String, Object?> ticketJson(String id) => {
  'id': id,
  'label': 'C-1-07',
  'door': 2,
  'qr': '$id.sig',
};
