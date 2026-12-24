import 'package:door/core/door_api.dart';
import 'package:door/core/door_store.dart';
import 'package:door/screens/camera_view.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';

void main() {
  Future<Harness> start(WidgetTester tester, {Object? fail}) async {
    final app = Harness()
      ..joined()
      ..api.fail = fail;
    await app.open(tester);
    return app;
  }

  testWidgets('green closes by itself', (tester) async {
    final app = await start(tester);
    await app.scan(tester, qr('good'));
    expect(find.text('Admit'), findsOneWidget);
    expect(find.byIcon(Icons.check_circle), findsOneWidget);
    await tester.pump(const Duration(seconds: 2));
    expect(find.text('Admit'), findsNothing);
    await app.close(tester);
  });

  final refusals = {
    'refunded': 'Refunded',
    'otherShow': 'Ticket for another show',
    'publicKeyPem': 'Not a valid ticket',
  };
  for (final MapEntry(key: name, value: text) in refusals.entries) {
    testWidgets('red says $text and closes on tap', (tester) async {
      final app = await start(tester);
      await app.scan(tester, qr(name));
      expect(find.text('Refuse'), findsOneWidget);
      expect(find.text(text), findsOneWidget);
      await tester.tap(find.text(text));
      await tester.pump();
      expect(find.text(text), findsNothing);
      await app.close(tester);
    });
  }

  testWidgets('a second read says when and where', (tester) async {
    final app = await start(tester);
    await app.scan(tester, qr('good'));
    await tester.pump(const Duration(seconds: 2));
    await app.scan(tester, qr('good'));
    expect(
      find.textContaining(
        RegExp(r'^Already scanned \d\d:\d\d:\d\d at Door 2$'),
      ),
      findsOneWidget,
    );
    await app.close(tester);
  });

  for (final (button, result, override) in [
    ('Let in', ScanResult.admitted, true),
    ('Turn away', ScanResult.wrongDoor, false),
  ]) {
    testWidgets('amber waits, then stores $button', (tester) async {
      final app = await start(tester, fail: const DoorOffline());
      await app.scan(tester, qr('otherDoor'));
      await tester.pump(const Duration(seconds: 5));
      expect(find.text('Door 1 · let in?'), findsOneWidget);
      expect(await app.store.pendingCount(), 0);

      await tester.tap(find.text(button));
      await app.settle(tester);
      final [scan] = await app.store.pending();
      expect((scan.result, scan.override), (result, override));
      expect(find.text('Door 1 · let in?'), findsNothing);
      await app.close(tester);
    });
  }

  testWidgets('counts what waits and who got in', (tester) async {
    final app = await start(tester, fail: const DoorOffline());
    await app.scan(tester, qr('good'));
    expect(find.text('1 waiting to send'), findsOneWidget);
    expect(find.text('1 admitted here'), findsOneWidget);
    await app.close(tester);
  });

  testWidgets('a pasted ticket is judged like a scanned one', (tester) async {
    final app = await start(tester);
    await tester.tap(find.text('Type or paste a ticket'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), qr('good'));
    await tester.tap(find.text('Check ticket'));
    await app.settle(tester);
    expect(find.text('Admit'), findsOneWidget);
    await app.close(tester);
  });

  testWidgets('leaving warns about unsent scans', (tester) async {
    final app = await start(tester, fail: const DoorOffline());
    await app.scan(tester, qr('good'));
    await tester.pump(const Duration(seconds: 2));
    await tester.tap(find.byTooltip('Leave this door'));
    await tester.pumpAndSettle();
    expect(find.textContaining('1 scan has not been sent'), findsOneWidget);
    await tester.tap(find.text('Leave'));
    await app.settle(tester);
    expect(find.text('Find show'), findsOneWidget);
    expect(app.sessions.saved, isNull);
  });

  testWidgets('a removed phone says so and can join again', (tester) async {
    final app = await start(tester, fail: const DeviceRevoked());
    expect(find.text('This phone was removed from the door'), findsOneWidget);
    await tester.tap(find.text('Join again'));
    await app.settle(tester);
    expect(find.text('Find show'), findsOneWidget);
  });

  test('a code held in view is read once until it has been gone 2 s', () {
    var now = DateTime(2026);
    final filter = ReadFilter(now: () => now);
    bool after(int ms, String code, {bool taken = true}) {
      now = now.add(Duration(milliseconds: ms));
      var read = false;
      filter.read(code, (_) => read = taken);
      return read;
    }

    expect(after(0, 'a'), isTrue);
    expect(after(250, 'a'), isFalse);
    expect(after(1900, 'a'), isFalse);
    expect(after(100, 'b'), isTrue);
    expect(after(2100, 'b'), isTrue);

    expect(after(100, 'c', taken: false), isFalse);
    expect(after(100, 'c'), isTrue);
  });

  testWidgets('the camera is told when a code was not taken', (tester) async {
    final app = await start(tester);
    expect(app.camera!(qr('good')), isTrue);
    await app.settle(tester);
    expect(app.camera!(qr('refunded')), isFalse);
    await tester.pump(const Duration(seconds: 2));
    expect(app.camera!(qr('refunded')), isTrue);
    await app.settle(tester);
    expect(find.text('Refunded'), findsOneWidget);
  });
}
