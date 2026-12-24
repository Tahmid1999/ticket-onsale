import 'package:door/core/door_api.dart';
import 'package:door/data/http_door_api.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';

void main() {
  Future<void> enterCode(WidgetTester tester, Harness app) async {
    await tester.enterText(find.byType(TextField), 'abcd2345');
    await tester.pump();
    await tester.tap(find.text('Find show'));
    await app.settle(tester);
  }

  testWidgets('joins a door and lands on the scanner', (tester) async {
    final app = Harness();
    await app.open(tester);
    await enterCode(tester, app);
    expect(find.text('ABCD2345'), findsNothing);
    expect(find.text('Fennel Wren'), findsOneWidget);
    expect(find.text('North Hall'), findsOneWidget);

    await tester.tap(find.text('Door 2'));
    await app.settle(tester);
    expect(find.text('Type or paste a ticket'), findsOneWidget);
    expect(app.sessions.saved!.token, 'token-a');
    await app.close(tester);
  });

  testWidgets('upper-cases the code as it is typed', (tester) async {
    final app = Harness();
    await app.open(tester);
    await tester.enterText(find.byType(TextField), 'abcd2345xyz');
    expect(find.text('ABCD2345'), findsOneWidget);
  });

  final errors = <Object, String>{
    const BadCode(): 'That code does not work. Check it or ask for a new one.',
    const DoorOffline(): 'No network. Check the connection and try again.',
    const SlowDown(): 'Too many tries. Wait ten minutes and try again.',
  };
  for (final MapEntry(key: error, value: message) in errors.entries) {
    testWidgets('explains $error', (tester) async {
      final app = Harness()..api.fail = error;
      await app.open(tester);
      await enterCode(tester, app);
      expect(find.text(message), findsOneWidget);
    });
  }

  testWidgets('opens and scans after a restart with no network', (
    tester,
  ) async {
    final app = Harness()
      ..joined()
      ..api.fail = const DoorOffline();
    await app.open(tester);
    expect(find.text('offline'), findsOneWidget);
    await app.scan(tester, qr('good'));
    expect(find.text('Block C · Row 4 · Seat 7 · first scan'), findsOneWidget);
    await app.close(tester);
  });
}
