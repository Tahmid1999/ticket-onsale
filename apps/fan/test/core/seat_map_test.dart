import 'dart:async';

import 'package:fake_async/fake_async.dart';
import 'package:fan/core/models.dart';
import 'package:fan/core/seat_map.dart';
import 'package:flutter_test/flutter_test.dart';

SeatSnapshot snapshot(int v, [SeatStatus first = SeatStatus.free]) =>
    SeatSnapshot(v, [
      Seat('s1', 'C-1-07', first, 4200, 2),
      const Seat('s2', 'C-1-08', SeatStatus.free, 4200, 2),
    ]);

SeatsMessage diff(int from, int v, SeatStatus status, {String show = 'show'}) =>
    SeatsMessage(show, from, v, {'s1': status});

void main() {
  late int fetches;
  late SeatSnapshot next;
  late SeatMap map;

  setUp(() async {
    fetches = 0;
    next = snapshot(5);
    map = SeatMap(
      showId: 'show',
      fetch: () async {
        fetches++;
        return next;
      },
    );
    await map.reload();
  });

  SeatStatus first() => map.seats.first.status;

  test('applies a diff that covers its version', () {
    map.apply(diff(3, 6, SeatStatus.held));

    expect(first(), SeatStatus.held);
    expect(map.version, 6);
    expect(fetches, 1);
  });

  test('applies the same version again, for a late batch', () {
    map.apply(diff(5, 5, SeatStatus.sold));

    expect(first(), SeatStatus.sold);
  });

  test('ignores an older diff', () {
    map.apply(diff(2, 4, SeatStatus.sold));

    expect(first(), SeatStatus.free);
    expect(map.version, 5);
    expect(fetches, 1);
  });

  test('reloads on a gap instead of patching over it', () async {
    next = snapshot(9, SeatStatus.sold);

    map.apply(diff(7, 8, SeatStatus.held));
    await pumpEventQueue();

    expect(fetches, 2);
    expect(map.version, 9);
    expect(first(), SeatStatus.sold);
  });

  test('ignores another show', () {
    map.apply(diff(5, 6, SeatStatus.sold, show: 'other'));

    expect(first(), SeatStatus.free);
  });

  test('tells listeners about changes', () async {
    var changes = 0;
    map.changes.listen((_) => changes++);

    map.apply(diff(5, 6, SeatStatus.held));
    await pumpEventQueue();

    expect(changes, 1);
  });

  test('only the newest reload lands', () async {
    final answers = <Completer<SeatSnapshot>>[];
    final slow = SeatMap(
      showId: 'show',
      fetch: () => (answers..add(Completer())).last.future,
    );
    unawaited(slow.reload());
    unawaited(slow.reload());

    answers[1].complete(snapshot(8, SeatStatus.sold));
    answers[0].complete(snapshot(4));
    await pumpEventQueue();

    expect(slow.version, 8);
  });

  test('retries a failed load', () {
    fakeAsync((time) {
      var tries = 0;
      final flaky = SeatMap(
        showId: 'show',
        fetch: () async =>
            ++tries == 1 ? throw Exception('offline') : snapshot(1),
      );

      flaky.reload();
      time.elapse(const Duration(seconds: 2));

      expect(flaky.version, 1);
    });
  });

  test('tells my seats from other people\'s', () {
    map.apply(diff(5, 6, SeatStatus.held));
    expect(map.lookOf('s1'), SeatLook.held);

    map.setOwn(['s1']);
    expect(map.lookOf('s1'), SeatLook.yours);

    map.setOwn(['s1'], paying: true);
    expect(map.lookOf('s1'), SeatLook.paying);

    map.apply(diff(6, 7, SeatStatus.sold));
    expect(map.lookOf('s1'), SeatLook.sold);
  });

  test('a picked seat stays picked while its hold is being asked for', () {
    expect(map.lookOf('s1', picked: {'s1'}), SeatLook.picked);
    map.apply(diff(5, 6, SeatStatus.held));

    expect(map.lookOf('s1', picked: {'s1'}, taking: true), SeatLook.picked);
    expect(map.lookOf('s1', picked: {'s1'}), SeatLook.held);
  });
}
