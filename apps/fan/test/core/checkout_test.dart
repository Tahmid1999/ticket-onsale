import 'package:fake_async/fake_async.dart';
import 'package:fan/core/api_error.dart';
import 'package:fan/core/checkout.dart';
import 'package:fan/core/server_clock.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';

const mine = 'GET /holds/mine';
const tickets = 'GET /tickets/mine';
const payRoute = 'POST /holds/h1/pay';
const confirmedRoute = 'POST /holds/h1/confirmed';

void main() {
  final start = DateTime.utc(2026, 12, 24, 10);
  final heldUntil = start.add(const Duration(minutes: 8));
  final payingUntil = start.add(const Duration(minutes: 9));
  late FakeServer server;

  setUp(() {
    server = FakeServer()
      ..on(tickets, [])
      ..on(confirmedRoute, null, status: 202)
      ..fail(mine, 404);
  });

  void held() => server.on(mine, holdJson(heldUntil: heldUntil));

  void paying(String intent) {
    server.on(mine, holdJson(status: 'paying', payingUntil: payingUntil));
    server.on(payRoute, {
      'clientSecret': 'pi_1_secret_x',
      'provider': 'stripe',
      'status': intent,
    }, status: 201);
  }

  void sold() {
    server
      ..fail(mine, 404)
      ..on(tickets, [ticketJson('t1')]);
  }

  void run(void Function(FakeAsync time, Checkout checkout) body) {
    fakeAsync((time) {
      final clock = ServerClock(time.getClock(start).now);
      final checkout = Checkout(
        api: server.api(clock: clock),
        showId: 'show',
        clock: clock,
      )..resume();
      time.flushMicrotasks();
      body(time, checkout);
      checkout.dispose();
    });
  }

  group('after the app was killed', () {
    test('with nothing taken, there is nothing to resume', () {
      run((time, c) => expect((c.state as NoHold).notice, isNull));
    });

    test('before paying, it shows the hold and its countdown', () {
      held();

      run((time, c) {
        expect(c.state, isA<Held>());
        expect(c.remaining, const Duration(minutes: 8));
        time.elapse(const Duration(minutes: 1));
        expect(c.remaining, const Duration(minutes: 7));
      });
    });

    test('after pay, it gets the same intent back for the card', () {
      paying('requires_payment_method');

      run((time, c) {
        expect((c.state as Paying).payment.clientSecret, 'pi_1_secret_x');
        expect(server.count(confirmedRoute), 0);
      });
    });

    test('after authorize, it confirms and waits for the ticket', () {
      paying('requires_capture');

      run((time, c) {
        expect(c.state, isA<AwaitingTicket>());
        expect(server.count(confirmedRoute), 1);

        sold();
        time.elapse(const Duration(seconds: 1));

        expect((c.state as Ticketed).tickets.single.id, 't1');
      });
    });

    test('after confirmed, it shows the ticket', () {
      sold();

      run((time, c) => expect(c.state, isA<Ticketed>()));
    });

    test('without a network, it says so and can be retried', () {
      server.offline = true;

      run((time, c) {
        expect(c.state, isA<CheckoutOffline>());
        server.offline = false;
        c.resume();
        time.flushMicrotasks();
        expect(c.state, isA<NoHold>());
      });
    });
  });

  test('takes a hold, pays and gets the ticket', () {
    server.on('POST /shows/show/holds', {
      'holdId': 'h1',
      'seatIds': ['s1'],
      'heldUntil': heldUntil.toIso8601String(),
    }, status: 201);

    run((time, c) {
      c.take(['s1'], 'pass');
      time.flushMicrotasks();
      expect(c.state, isA<Held>());

      paying('requires_payment_method');
      c.pay();
      time.flushMicrotasks();
      expect(c.state, isA<Paying>());
      expect(c.remaining, const Duration(minutes: 9));

      c.cardConfirmed();
      time.flushMicrotasks();
      sold();
      time.elapse(const Duration(seconds: 1));

      expect(c.state, isA<Ticketed>());
    });
  });

  test('a second hold is the first one resumed', () {
    server.fail('POST /shows/show/holds', 409, 'active_hold');

    run((time, c) {
      held();
      c.take(['s1'], 'pass');
      time.flushMicrotasks();

      expect(c.state, isA<Held>());
    });
  });

  test('a refused take is left to the caller', () {
    server.fail('POST /shows/show/holds', 409, 'taken');

    run((time, c) {
      Object? failure;
      c.take(['s1'], 'pass').catchError((Object e) => failure = e);
      time.flushMicrotasks();

      expect((failure as ApiError).code, ApiCode.taken);
      expect(c.state, isA<NoHold>());
    });
  });

  test('releases a hold', () {
    held();
    server.on('DELETE /holds/h1', null, status: 204);

    run((time, c) {
      c.release();
      time.flushMicrotasks();

      expect((c.state as NoHold).notice, CheckoutNotice.released);
    });
  });

  test('paying too late says the hold expired', () {
    held();
    server.fail(payRoute, 409, 'expired');

    run((time, c) {
      c.pay();
      time.flushMicrotasks();

      expect((c.state as NoHold).notice, CheckoutNotice.expired);
    });
  });

  test('at zero a swept hold is gone', () {
    held();

    run((time, c) {
      server.fail(mine, 404);
      time.elapse(const Duration(minutes: 8));

      expect((c.state as NoHold).notice, CheckoutNotice.expired);
    });
  });

  test('a hold that lapses with the card form open keeps being checked', () {
    paying('requires_payment_method');

    run((time, c) {
      time.elapse(const Duration(minutes: 9, seconds: 1));
      expect(c.state, isA<Paying>());
      expect(c.remaining, Duration.zero);

      server.fail(mine, 404);
      time.elapse(const Duration(seconds: 3));

      expect((c.state as NoHold).notice, CheckoutNotice.expired);
    });
  });

  test('an extended pay window moves the countdown', () {
    paying('requires_payment_method');

    run((time, c) {
      server.on(
        mine,
        holdJson(
          status: 'paying',
          payingUntil: payingUntil.add(const Duration(minutes: 2)),
        ),
      );
      time.elapse(const Duration(minutes: 9));

      expect(c.remaining, const Duration(minutes: 2));
    });
  });

  test('a payment that falls through is told, even with older tickets', () {
    paying('requires_payment_method');
    server.on(tickets, [ticketJson('old')]);

    run((time, c) {
      c.cardConfirmed();
      time.flushMicrotasks();
      server.fail(mine, 404);
      time.elapse(const Duration(seconds: 1));

      expect((c.state as NoHold).notice, CheckoutNotice.dropped);
    });
  });

  test('keeps waiting for the ticket through a lost network', () {
    paying('processing');

    run((time, c) {
      server.offline = true;
      time.elapse(const Duration(seconds: 12));
      expect(c.state, isA<AwaitingTicket>());

      server.offline = false;
      sold();
      time.elapse(const Duration(seconds: 5));

      expect(c.state, isA<Ticketed>());
    });
  });
}
