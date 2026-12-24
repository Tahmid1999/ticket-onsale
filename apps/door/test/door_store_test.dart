import 'dart:io';

import 'package:door/core/door_store.dart';
import 'package:door/data/hive_door_store.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hive_ce/hive.dart';

void main() {
  late Directory dir;

  setUp(() async {
    dir = await Directory.systemTemp.createTemp('door_store');
    Hive.init(dir.path);
  });

  tearDown(() async {
    await Hive.close();
    await dir.delete(recursive: true);
  });

  final at = DateTime.utc(2026, 12, 31, 19, 42, 7);
  final stores = <String, Future<DoorStore> Function()>{
    'memory': () async => MemoryDoorStore(),
    'hive': () => HiveDoorStore.open('token-a'),
  };

  Future<ScanRecord> admit(DoorStore store, String id, {int door = 2}) => store
      .add(ticketId: id, at: at, result: ScanResult.admitted, door: door);

  for (final MapEntry(key: name, value: open) in stores.entries) {
    group(name, () {
      test('numbers scans from 1 and hands them out in order', () async {
        final store = await open();
        for (var i = 1; i <= 11; i++) {
          await admit(store, 't-$i');
        }
        final batch = await store.pending(limit: 10);
        expect(batch.map((s) => s.seq), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
        expect(await store.pendingCount(), 11);
      });

      test('keeps the admission after the scan is confirmed', () async {
        final store = await open();
        await admit(store, 't-1');
        await store.confirm(1);
        expect(await store.pendingCount(), 0);
        expect((await store.admission('t-1'))!.door, 2);
      });

      test('remembers the first admission only', () async {
        final store = await open();
        await admit(store, 't-1');
        await admit(store, 't-1', door: 3);
        expect((await store.admission('t-1'))!.door, 2);
      });

      test('counts each person let in once', () async {
        final store = await open();
        await admit(store, 't-1');
        await admit(store, 't-1');
        await admit(store, 't-2');
        await store.confirm(3);
        expect(await store.admittedCount(), 2);
      });

      test('does not count a refused scan as an admission', () async {
        final store = await open();
        await store.add(
          ticketId: 't-1',
          at: at,
          result: ScanResult.wrongDoor,
          door: 2,
        );
        expect(await store.admission('t-1'), isNull);
      });
    });
  }

  test('hive store survives being closed and reopened', () async {
    var store = await HiveDoorStore.open('token-a');
    await admit(store, 't-1');
    await admit(store, 't-2');
    await store.confirm(2);
    await admit(store, 't-3');
    await Hive.close();

    store = await HiveDoorStore.open('token-a');
    expect((await store.pending()).map((s) => s.seq), [3]);
    expect((await store.admission('t-1'))!.at, at);
    expect((await admit(store, 't-4')).seq, 4);
  });

  test('hive store starts its own numbering for another token', () async {
    await admit(await HiveDoorStore.open('token-a'), 't-1');
    final other = await HiveDoorStore.open('token-b');
    expect(await other.pendingCount(), 0);
    expect((await admit(other, 't-2')).seq, 1);
  });
}
