import 'package:fake_async/fake_async.dart';
import 'package:fan/core/live_socket.dart';
import 'package:fan/core/queue.dart';
import 'package:fan/core/server_clock.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';

const me = 'GET /queue/show/me';
const join = 'POST /queue/show/join';

void main() {
  final start = DateTime.utc(2026, 12, 24, 10);
  late FakeServer server;
  late FakeLiveSocket socket;

  setUp(() {
    server = FakeServer();
    socket = FakeLiveSocket();
    server.on(join, {'position': 4}, status: 201);
    server.on(me, {
      'state': 'waiting',
      'position': 4,
      'aheadOf': 3,
      'etaSec': 2,
    });
  });

  void run(void Function(FakeAsync time, QueueMachine queue) body) {
    fakeAsync((time) {
      final clock = ServerClock(time.getClock(start).now);
      final queue = QueueMachine(
        api: server.api(clock: clock),
        showId: 'show',
        events: socket.events,
        clock: clock,
      )..start();
      time.flushMicrotasks();
      body(time, queue);
      queue.dispose();
    });
  }

  String pass([Duration left = const Duration(minutes: 10)]) =>
      passFor('show', start.add(left));

  test('joins and then polls while waiting', () {
    run((time, queue) {
      expect((queue.state as QueueWaiting).ahead, 3);

      time.elapse(const Duration(seconds: 7));

      expect(server.count(me), 3);
    });
  });

  test('follows the socket, which counts the fan in the position', () {
    run((time, queue) {
      socket.push(const LiveQueuePlace(2, 1));

      expect((queue.state as QueueWaiting).ahead, 1);
    });
  });

  test('is admitted by the socket and stops polling', () {
    run((time, queue) {
      socket.push(LiveAdmitted(pass()));
      time.elapse(const Duration(seconds: 30));

      expect((queue.state as QueueAdmitted).ending, isFalse);
      expect(server.count(me), 1);
    });
  });

  test('is admitted by a poll when the socket is silent', () {
    run((time, queue) {
      final token = pass();
      server.on(me, {'state': 'admitted', 'pass': token});

      time.elapse(const Duration(seconds: 3));

      expect((queue.state as QueueAdmitted).pass, token);
    });
  });

  test('ignores a pass for another show', () {
    run((time, queue) {
      socket.push(LiveAdmitted(passFor('other', start)));

      expect(queue.state, isA<QueueWaiting>());
    });
  });

  test('warns before the pass ends, then asks to rejoin', () {
    run((time, queue) {
      socket.push(LiveAdmitted(pass()));

      time.elapse(const Duration(minutes: 9, seconds: 1));
      expect((queue.state as QueueAdmitted).ending, isTrue);

      time.elapse(const Duration(minutes: 1));
      expect(queue.state, isA<QueuePassExpired>());

      queue.rejoin();
      time.flushMicrotasks();
      expect(queue.state, isA<QueueWaiting>());
      expect(server.count(join), 2);
    });
  });

  test('a lapsed place can be taken again', () {
    run((time, queue) {
      server.fail(me, 404, 'Not Found');

      time.elapse(const Duration(seconds: 3));

      expect(queue.state, isA<QueueDropped>());
    });
  });

  test('an ended show is final', () {
    server.fail(join, 404, 'show_ended');

    run((time, queue) => expect(queue.state, isA<QueueEnded>()));
  });

  test('keeps trying to join without a network', () {
    server.offline = true;

    run((time, queue) {
      expect(queue.state, isA<QueueJoining>());
      server.offline = false;

      time.elapse(const Duration(seconds: 3));

      expect(queue.state, isA<QueueWaiting>());
    });
  });

  test('keeps the place on screen through a failed poll', () {
    run((time, queue) {
      server.offline = true;

      time.elapse(const Duration(seconds: 3));

      expect(queue.state, isA<QueueWaiting>());
    });
  });
}
