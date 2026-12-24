import 'dart:convert';
import 'dart:io';

import 'package:door/core/door_store.dart';
import 'package:door/core/gate.dart';
import 'package:door/core/manifest.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final fixtures =
      jsonDecode(File('test/fixtures/tickets.json').readAsStringSync())
          as Map<String, dynamic>;
  String qr(String name) => fixtures[name] as String;

  Manifest manifest({List<Map<String, Object>> admitted = const []}) =>
      Manifest.fromJson({
        'show': {
          'id': 'show-1',
          'title': 'Fennel Wren',
          'startsAt': '2026-12-31T19:00:00.000Z',
        },
        'door': 2,
        'version': 'v1',
        'publicKeyPem': fixtures['publicKeyPem'],
        'tickets': [
          {'id': 't-1', 'seat': 'C-4-07'},
          {'id': 't-3', 'seat': 'C-4-08'},
        ],
        'revoked': ['t-3'],
        'admitted': admitted,
      });

  late MemoryDoorStore store;
  late DateTime now;
  Gate gate([Manifest? m]) =>
      Gate(manifest: m ?? manifest(), store: store, now: () => now);

  setUp(() {
    store = MemoryDoorStore();
    now = DateTime.utc(2026, 12, 31, 19, 42, 7);
  });

  test('lets a good ticket in once and stores the scan', () async {
    final verdict = await gate().scan(qr('good'));
    expect(verdict.result, ScanResult.admitted);
    expect(verdict.ticket!.seat, 'C-4-07');
    final [scan] = await store.pending();
    expect(scan.toJson(), {
      'seq': 1,
      'ticketId': 't-1',
      'scannedAt': '2026-12-31T19:42:07.000Z',
      'result': 'admitted',
      'override': false,
    });
  });

  test(
    'refuses the second scan and says when and where the first was',
    () async {
      await gate().scan(qr('good'));
      now = now.add(const Duration(minutes: 5));
      final again = await gate().scan(qr('good'));
      expect(again.result, ScanResult.duplicate);
      expect(again.earlier!.at, DateTime.utc(2026, 12, 31, 19, 42, 7));
      expect(again.earlier!.door, 2);
    },
  );

  test('refuses a ticket another phone already let in', () async {
    final m = manifest(
      admitted: [
        {'ticketId': 't-1', 'at': '2026-12-31T19:30:00.000Z', 'door': 3},
      ],
    );
    final verdict = await gate(m).scan(qr('good'));
    expect(verdict.result, ScanResult.duplicate);
    expect(verdict.earlier!.door, 3);
  });

  test(
    'refuses refunded, other-show and forged tickets and stores each',
    () async {
      expect((await gate().scan(qr('refunded'))).result, ScanResult.revoked);
      expect((await gate().scan(qr('otherShow'))).result, ScanResult.otherShow);
      expect((await gate().scan('nonsense')).result, ScanResult.forged);
      final scans = await store.pending();
      expect(scans.map((s) => s.result.wire), [
        'revoked',
        'other_show',
        'forged',
      ]);
      expect(scans.last.toJson().containsKey('ticketId'), isFalse);
    },
  );

  test('a ticket sold after the download still gets in', () async {
    expect((await gate().scan(qr('soldLater'))).result, ScanResult.admitted);
  });

  test('asks before letting in another door\'s ticket', () async {
    final verdict = await gate().scan(qr('otherDoor'));
    expect(verdict.result, ScanResult.wrongDoor);
    expect(verdict.ticket!.door, 1);
    expect(await store.pending(), isEmpty);
  });

  test('an override is stored as admitted and blocks the next scan', () async {
    final verdict = await gate().scan(qr('otherDoor'));
    await gate().answer(verdict, letIn: true);
    final [scan] = await store.pending();
    expect(scan.result, ScanResult.admitted);
    expect(scan.override, isTrue);
    expect((await gate().scan(qr('otherDoor'))).result, ScanResult.duplicate);
  });

  test('a double tap on let in stores one admission', () async {
    final verdict = await gate().scan(qr('otherDoor'));
    final sameGate = gate();
    await Future.wait([
      sameGate.answer(verdict, letIn: true),
      sameGate.answer(verdict, letIn: true),
    ]);
    expect(await store.pending(), hasLength(1));
  });

  test('a turned-away ticket is stored and may come back', () async {
    final verdict = await gate().scan(qr('otherDoor'));
    await gate().answer(verdict, letIn: false);
    expect((await store.pending()).single.result, ScanResult.wrongDoor);
    expect((await gate().scan(qr('otherDoor'))).result, ScanResult.wrongDoor);
  });
}
