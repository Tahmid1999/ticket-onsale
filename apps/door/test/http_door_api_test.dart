import 'dart:async';
import 'dart:convert';

import 'package:door/core/door_api.dart';
import 'package:door/core/door_store.dart';
import 'package:door/data/http_door_api.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  HttpDoorApi api(
    Future<http.Response> Function(http.Request) handler, {
    String? token,
  }) => HttpDoorApi(
    baseUrl: 'http://api.test',
    client: MockClient(handler),
    token: token,
    timeout: const Duration(milliseconds: 50),
  );

  Future<http.Response> reply(Object body, [int status = 200]) async =>
      http.Response(jsonEncode(body), status);

  test('lookup sends the code in the body and reads the doors', () async {
    final found = await api((request) {
      expect(request.method, 'POST');
      expect(request.url.toString(), 'http://api.test/door/lookup');
      expect(jsonDecode(request.body), {'code': 'ABCD2345'});
      return reply({
        'show': {
          'id': 'show-1',
          'title': 'Fennel Wren',
          'startsAt': '2026-12-31T19:00:00.000Z',
        },
        'workspace': {'name': 'North Hall'},
        'doors': [1, 2],
      }, 201);
    }).lookup('ABCD2345');
    expect(found.title, 'Fennel Wren');
    expect(found.workspace, 'North Hall');
    expect(found.doors, [1, 2]);
  });

  test('join returns the token and device id', () async {
    final joined = await api((request) {
      expect(jsonDecode(request.body), {'code': 'ABCD2345', 'door': 2});
      return reply({'token': 'secret', 'deviceId': 'dev-1', 'door': 2});
    }).join('ABCD2345', 2);
    expect(joined.token, 'secret');
    expect(joined.deviceId, 'dev-1');
  });

  test('sends a batch with the bearer token', () async {
    final result =
        await api(token: 'secret', (request) {
          expect(request.headers['authorization'], 'Bearer secret');
          expect(jsonDecode(request.body), {
            'sentAt': '2026-12-31T19:00:00.000Z',
            'pending': 3,
            'scans': <Object>[],
          });
          return reply({'accepted': 0, 'lastSeq': 4, 'version': 'v2'});
        }).sendBatch(
          sentAt: DateTime.utc(2026, 12, 31, 19),
          pending: 3,
          scans: <ScanRecord>[],
        );
    expect((result.lastSeq, result.version), (4, 'v2'));
  });

  final failures = <String, (Future<http.Response> Function(), Matcher)>{
    'revoked': (
      () => reply({'code': 'device_revoked'}, 401),
      isA<DeviceRevoked>(),
    ),
    'rate limit': (() => reply({'code': 'slow_down'}, 429), isA<SlowDown>()),
    'bad code': (() => reply({'code': 'bad_code'}, 404), isA<BadCode>()),
    'server error': (() => reply({}, 502), isA<DoorOffline>()),
    'html page': (
      () async => http.Response('<html>', 200),
      isA<DoorOffline>(),
    ),
    'wrong shape': (() => reply({'nope': 1}), isA<DoorOffline>()),
    'no socket': (
      () async => throw http.ClientException('refused'),
      isA<DoorOffline>(),
    ),
    'timeout': (() => Completer<http.Response>().future, isA<DoorOffline>()),
  };

  for (final MapEntry(key: name, value: (respond, error)) in failures.entries) {
    test('turns $name into the right error', () async {
      await expectLater(
        api((_) => respond()).lookup('ABCD2345'),
        throwsA(error),
      );
    });
  }
}
