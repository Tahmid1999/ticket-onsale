import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';

void main() {
  testWidgets('shows the sale with the date in the time of the venue', (
    tester,
  ) async {
    phoneSize(tester);
    final phone = Phone(tester);
    await phone.open();

    expect(find.text('Night of Strings'), findsOneWidget);
    // 18:00 UTC is 20:00 in Berlin in July.
    expect(find.textContaining('Stadthalle'), findsOneWidget);
    expect(find.textContaining('8:00'), findsOneWidget);
    expect(find.textContaining('€45.00'), findsOneWidget);
    expect(find.text('Join the queue'), findsOneWidget);
    await phone.close();
  });

  testWidgets('says the server cannot be reached and tries again', (
    tester,
  ) async {
    final phone = Phone(tester)..server.offline = true;
    await phone.open();
    expect(find.text("The ticket server can't be reached."), findsOneWidget);

    phone.server.offline = false;
    await phone.tap(find.text('Try again'));
    expect(find.text('Night of Strings'), findsOneWidget);
    await phone.close();
  });

  testWidgets('a held seat leads straight to the seats', (tester) async {
    final phone = Phone(tester)
      ..server.on(mineRoute, {
        'holdId': 'h1',
        'seatIds': ['C-4-07'],
        'status': 'held',
        'heldUntil': '2099-01-01T00:00:00Z',
      });
    await phone.open();
    expect(find.text('Join the queue'), findsNothing);

    await phone.tap(find.text('Go to the seats'));
    expect(find.byKey(const Key('hall')), findsOneWidget);
    await phone.close();
  });

  testWidgets('coming back after the weekly change opens the new show', (
    tester,
  ) async {
    final phone = Phone(tester);
    await phone.open();
    phone.server
      ..on(demoRoute, {'id': 'show-2'})
      ..on('GET /shows/show-2', {
        ...showJson(),
        'id': 'show-2',
        'title': 'Night of Drums',
      })
      ..on('GET /tickets/mine?showId=show-2', [])
      ..fail('GET /holds/mine?showId=show-2', 404);

    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await phone.settle();

    expect(find.text('Night of Drums'), findsOneWidget);
    expect(find.text('Night of Strings'), findsNothing);
    await phone.close();
  });

  testWidgets('coming back with seats held stays with their show', (
    tester,
  ) async {
    final phone = Phone(tester)..holding(['C-1-10']);
    await phone.open();
    phone.server.on(demoRoute, {'id': 'show-2'});

    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await phone.settle();

    expect(find.text('Night of Strings'), findsOneWidget);
    expect(find.text('Go to the seats'), findsOneWidget);
    await phone.close();
  });

  testWidgets('leads to the wallet', (tester) async {
    final phone = Phone(tester);
    await phone.open();
    await phone.tap(find.byTooltip('Your tickets'));
    expect(find.text('Your tickets'), findsOneWidget);
    await phone.close();
  });

  testWidgets('speaks German', (tester) async {
    final phone = Phone(tester);
    await phone.open(locale: const Locale('de'));
    expect(find.text('Anstellen'), findsOneWidget);
    await phone.close();
  });
}
