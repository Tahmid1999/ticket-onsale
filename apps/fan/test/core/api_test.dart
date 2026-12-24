import 'dart:convert';

import 'package:fan/core/api.dart';
import 'package:fan/core/api_error.dart';
import 'package:fan/core/models.dart';
import 'package:fan/core/server_clock.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';

void main() {
  late FakeServer server;
  late Api api;

  setUp(() {
    server = FakeServer();
    api = server.api();
  });

  test('keeps the guest cookie and sends it on the next call', () async {
    server.routes['POST /fans/me'] = (_) => reply(
      {'id': 'fan-1', 'displayName': 'Guest 0001'},
      headers: {'set-cookie': 'to_fan=s%3Aabc; Path=/; HttpOnly'},
    );
    server.on('GET /tickets/mine', []);

    await api.ensureFan();
    await api.myTickets('show');

    expect(server.requests.last.headers['cookie'], 'to_fan=s%3Aabc');
  });

  test('asks for a guest once however many callers there are', () async {
    await Future.wait([api.ensureFan(), api.ensureFan()]);

    expect(server.count('POST /fans/me'), 1);
  });

  test('tries for a guest again after a failure', () async {
    server.offline = true;
    await expectLater(api.ensureFan(), throwsA(isA<NetworkFailure>()));
    server.offline = false;

    expect((await api.ensureFan()).id, 'fan-1');
  });

  test('reads a show and its seats', () async {
    server.on('GET /shows/show', {
      'id': 'show',
      'title': 'Night',
      'startsAt': '2026-12-24T20:00:00.000Z',
      'onSaleAt': '2026-12-24T09:00:00.000Z',
      'kind': 'onsale',
      'venue': {'id': 'v', 'name': 'Theatre'},
      'prices': [
        {'label': 'A', 'cents': 6200},
      ],
      'holdMs': 480000,
      'payingMs': 300000,
      'seatVersion': 3,
    });
    server.on('GET /shows/show/seats', {
      'v': 3,
      'seats': [
        ['s1', 'C-1-07', 'sold', 4200, 2],
      ],
    });

    final show = await api.getShow('show');
    final map = await api.getSeats('show');

    expect(show.venueName, 'Theatre');
    expect(show.prices.single.cents, 6200);
    expect(map.v, 3);
    expect(map.seats.single.status, SeatStatus.sold);
    expect(map.seats.single.door, 2);
  });

  test('sends the pass and the seats when taking a hold', () async {
    server.on('POST /shows/show/holds', {
      'holdId': 'h1',
      'seatIds': ['s1'],
      'heldUntil': '2026-12-24T10:08:00.000Z',
    }, status: 201);

    final hold = await api.takeHold('show', ['s1'], 'the-pass');

    final request = server.requests.single;
    expect(request.headers['x-admission'], 'the-pass');
    expect(jsonDecode(request.body), {
      'seatIds': ['s1'],
    });
    expect(hold.status, HoldStatus.held);
    expect(hold.deadline, DateTime.utc(2026, 12, 24, 10, 8));
  });

  test('asks for the hold of one show, and none is not an error', () async {
    server.fail('GET /holds/mine', 404, 'Not Found');

    expect(await api.myHold('show'), isNull);
    expect(server.requests.single.url.query, 'show=show');
  });

  test('takes the empty answers of release and confirmed', () async {
    server.on('DELETE /holds/h1', null, status: 204);
    server.on('POST /holds/h1/confirmed', null, status: 202);

    await api.releaseHold('h1');
    await api.confirmed('h1');

    expect(server.requests, hasLength(2));
  });

  test('names the stub intent from the client secret', () async {
    server.on('POST /stub/intents/pi_1/authorize', {'status': 'ok'});

    await api.stubAuthorize('pi_1_secret_x');

    expect(server.requests, hasLength(1));
  });

  const codes = {
    'bad_seats': ApiCode.badSeats,
    'too_many': ApiCode.tooMany,
    'taken': ApiCode.taken,
    'active_hold': ApiCode.activeHold,
    'sales_closed': ApiCode.salesClosed,
    'race_show': ApiCode.raceShow,
    'paying': ApiCode.paying,
    'not_active': ApiCode.notActive,
    'expired': ApiCode.expired,
    'too_many_checkouts': ApiCode.tooManyCheckouts,
    'show_ended': ApiCode.showEnded,
    'show_required': ApiCode.showRequired,
    'Unauthorized': ApiCode.other,
  };

  for (final MapEntry(:key, :value) in codes.entries) {
    test('types the error $key', () async {
      server.fail('POST /holds/h1/pay', 409, key);

      await expectLater(
        api.pay('h1'),
        throwsA(isA<ApiError>().having((e) => e.code, 'code', value)),
      );
    });
  }

  test('carries the lost seats and the other hold', () async {
    server.on('POST /shows/show/holds', {
      'error': 'taken',
      'seatIds': ['s1'],
      'holdId': 'h9',
    }, status: 409);

    await expectLater(
      api.takeHold('show', ['s1'], 'p'),
      throwsA(
        isA<ApiError>()
            .having((e) => e.status, 'status', 409)
            .having((e) => e.seatIds, 'seatIds', ['s1'])
            .having((e) => e.holdId, 'holdId', 'h9'),
      ),
    );
  });

  test('a proxy error page is an API error with its status', () async {
    server.routes['GET /tickets/mine'] = (_) => reply(null, status: 502);

    await expectLater(
      api.myTickets('show'),
      throwsA(isA<ApiError>().having((e) => e.status, 'status', 502)),
    );
  });

  test('a page that is not JSON counts as network trouble', () async {
    server.routes['GET /tickets/mine'] = (_) => reply(null);

    await expectLater(api.myTickets('show'), throwsA(isA<NetworkFailure>()));
  });

  test('takes the time from the Date header', () async {
    final clock = ServerClock(() => DateTime.utc(2026, 12, 24, 11));
    server.routes['GET /tickets/mine'] = (_) =>
        reply([], headers: {'date': 'Thu, 24 Dec 2026 10:00:00 GMT'});

    await server.api(clock: clock).myTickets('show');

    expect(clock.now().hour, 10);
  });

  group('an expired guest', () {
    late MemoryStore store;
    var guests = 0;

    // The server knows only the guest it made last.
    setUp(() {
      store = MemoryStore()..values['to_fan'] = 'old';
      guests = 0;
      api = server.api(store: store);
      server.routes['POST /fans/me'] = (_) {
        guests++;
        return reply({
          'id': 'fan-$guests',
          'displayName': 'Guest',
        }, headers: guests > 1 ? {'set-cookie': 'to_fan=new; Path=/'} : {});
      };
      server.routes['GET /tickets/mine'] = (request) =>
          request.headers['cookie'] == 'to_fan=new'
          ? reply([])
          : reply({'statusCode': 401}, status: 401);
    });

    test('is replaced and the call repeated', () async {
      await api.ensureFan();

      expect(await api.myTickets('show'), isEmpty);
      expect(server.count('GET /tickets/mine'), 2);
      expect((await api.ensureFan()).id, 'fan-2');
      expect(guests, 2);
    });

    test('is replaced once however many calls find out', () async {
      await api.ensureFan();

      await Future.wait([api.myTickets('a'), api.myTickets('b')]);

      expect(guests, 2);
    });

    test('is not replaced twice for one call', () async {
      server.fail('GET /tickets/mine', 401);
      await api.ensureFan();

      await expectLater(api.myTickets('show'), throwsA(isA<ApiError>()));
      expect(guests, 2);
      expect(server.count('GET /tickets/mine'), 2);
    });

    test('a refused new guest is not retried', () async {
      server.fail('POST /fans/me', 401);

      await expectLater(api.ensureFan(), throwsA(isA<ApiError>()));
      expect(server.count('POST /fans/me'), 1);
    });
  });

  group('your data', () {
    late MemoryStore store;

    setUp(() {
      store = MemoryStore()..values['to_fan'] = 'first';
      api = server.api(store: store);
    });

    test('is exported as the text the server sent', () async {
      server.on('GET /fans/me/export', {'displayName': 'Guest 0001'});

      expect(await api.exportMe(), '{"displayName":"Guest 0001"}');
      expect(server.requests.single.headers['cookie'], 'to_fan=first');
    });

    test('without a cookie nothing is asked and no guest is made', () async {
      store.values.clear();

      for (final call in [api.exportMe, api.deleteMe]) {
        await expectLater(
          call(),
          throwsA(isA<ApiError>().having((e) => e.status, 'status', 401)),
        );
      }
      expect(server.requests, isEmpty);
    });

    test('an unknown guest is not replaced', () async {
      server.fail('GET /fans/me/export', 401);

      await expectLater(api.exportMe(), throwsA(isA<ApiError>()));
      expect(server.count('POST /fans/me'), 0);
    });

    test('after deleting, the next call makes a new guest', () async {
      server.on('DELETE /fans/me', null, status: 204);
      await api.ensureFan();

      await api.deleteMe();

      expect(store.values, isEmpty);
      await api.ensureFan();
      expect(server.count('POST /fans/me'), 2);
    });

    test('an unknown guest is forgotten when deleting', () async {
      server.fail('DELETE /fans/me', 401);
      await api.ensureFan();

      await expectLater(api.deleteMe(), throwsA(isA<ApiError>()));

      expect(store.values, isEmpty);
      expect(server.count('POST /fans/me'), 1);
      await api.ensureFan();
      expect(server.count('POST /fans/me'), 2);
    });

    test('a running payment keeps the guest', () async {
      server.fail('DELETE /fans/me', 409, 'paying');

      await expectLater(
        api.deleteMe(),
        throwsA(isA<ApiError>().having((e) => e.code, 'code', ApiCode.paying)),
      );
      expect(store.values['to_fan'], 'first');
    });
  });
}
