import 'dart:convert';

import 'package:http/http.dart' as http;

import '../core/door_api.dart';
import '../core/door_store.dart';
import '../core/manifest.dart';

class BadCode implements Exception {
  const BadCode();
}

class FoundShow {
  const FoundShow({
    required this.title,
    required this.startsAt,
    required this.workspace,
    required this.doors,
  });

  final String title;
  final DateTime startsAt;
  final String workspace;
  final List<int> doors;
}

class Joined {
  const Joined({required this.token, required this.deviceId});

  final String token;
  final String deviceId;
}

abstract interface class DoorClient implements DoorApi {
  Future<FoundShow> lookup(String code);

  Future<Joined> join(String code, int door);
}

class HttpDoorApi implements DoorClient {
  HttpDoorApi({
    required this.baseUrl,
    required this.client,
    this.token,
    this.timeout = const Duration(seconds: 10),
  });

  final String baseUrl;
  final http.Client client;
  final String? token;
  final Duration timeout;

  @override
  Future<FoundShow> lookup(String code) =>
      _call('/door/lookup', {'code': code}, (json) {
        final show = json['show'] as Map<String, dynamic>;
        return FoundShow(
          title: show['title'] as String,
          startsAt: DateTime.parse(show['startsAt'] as String),
          workspace: (json['workspace'] as Map)['name'] as String,
          doors: (json['doors'] as List).cast<int>().toList(),
        );
      });

  @override
  Future<Joined> join(String code, int door) => _call(
    '/door/join',
    {'code': code, 'door': door},
    (json) => Joined(
      token: json['token'] as String,
      deviceId: json['deviceId'] as String,
    ),
  );

  @override
  Future<Manifest> manifest() =>
      _call('/door/manifest', null, Manifest.fromJson);

  @override
  Future<BatchReply> sendBatch({
    required DateTime sentAt,
    required int pending,
    required List<ScanRecord> scans,
  }) => _call(
    '/door/batch',
    {
      'sentAt': sentAt.toUtc().toIso8601String(),
      'pending': pending,
      'scans': [for (final scan in scans) scan.toJson()],
    },
    (json) => BatchReply(
      lastSeq: json['lastSeq'] as int,
      version: json['version'] as String,
    ),
  );

  /// GET without a body, POST with one.
  Future<T> _call<T>(
    String path,
    Map<String, Object>? body,
    T Function(Map<String, dynamic>) read,
  ) async {
    final url = Uri.parse('$baseUrl$path');
    final headers = {
      if (token != null) 'authorization': 'Bearer $token',
      if (body != null) 'content-type': 'application/json',
    };
    try {
      final request = body == null
          ? client.get(url, headers: headers)
          : client.post(url, headers: headers, body: jsonEncode(body));
      final response = await request.timeout(timeout);
      if (response.statusCode == 429) throw const SlowDown();
      final json =
          jsonDecode(utf8.decode(response.bodyBytes)) as Map<String, dynamic>;
      switch ((response.statusCode, json['code'])) {
        case (401, 'device_revoked'):
          throw const DeviceRevoked();
        case (404, 'bad_code'):
          throw const BadCode();
        case (>= 200 && < 300, _):
          return read(json);
        default:
          throw const DoorOffline();
      }
    } on SlowDown {
      rethrow;
    } on DeviceRevoked {
      rethrow;
    } on BadCode {
      rethrow;
    } catch (_) {
      // Sockets, timeouts and bodies of the wrong shape, which throw Errors.
      throw const DoorOffline();
    }
  }
}
