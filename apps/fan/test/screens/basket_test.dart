import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';

Future<Phone> _basket(
  WidgetTester tester, {
  Duration left = const Duration(minutes: 5),
}) async {
  phoneSize(tester);
  final phone = Phone(tester)
    ..holding(['C-1-10', 'C-1-11'], left: left)
    ..payable();
  await phone.open();
  await phone.tap(find.text('Your seats'));
  return phone;
}

void main() {
  testWidgets('lists the seats with the total, the VAT and the time left', (
    tester,
  ) async {
    final phone = await _basket(tester);
    expect(find.text('C, row A, seat 10'), findsOneWidget);
    expect(find.text('C, row A, seat 11'), findsOneWidget);
    expect(find.text('Total €90.00'), findsOneWidget);
    expect(find.text('incl. €5.88 VAT (7%)'), findsOneWidget);
    expect(find.textContaining('Yours · 4:5'), findsOneWidget);
    expect(find.text('Pay €90.00 incl. VAT'), findsOneWidget);
    await phone.close();
  });

  testWidgets('a hold that runs out is said, with a way back', (tester) async {
    final phone = await _basket(tester, left: const Duration(seconds: 90));
    await phone.wait(const Duration(seconds: 40));
    expect(find.text('1 minute left.'), findsOneWidget);

    phone.server.fail(mineRoute, 404);
    await phone.wait(const Duration(seconds: 60));
    expect(
      find.text('Your hold ran out and the seats went back on sale.'),
      findsOneWidget,
    );
    await phone.tap(find.text('Pick seats again'));
    expect(find.text('Join the queue'), findsOneWidget);
    await phone.close();
  });

  testWidgets('paying without a network says so and keeps the seats', (
    tester,
  ) async {
    final phone = await _basket(tester);
    phone.server.offline = true;
    await phone.tap(find.text('Pay €90.00 incl. VAT'));
    expect(
      find.text("The ticket server didn't answer. Try again."),
      findsOneWidget,
    );
    expect(find.text('Pay €90.00 incl. VAT'), findsOneWidget);
    await phone.close();
  });

  testWidgets('too many checkouts is said', (tester) async {
    final phone = await _basket(tester);
    phone.server.fail(payRoute, 429, 'too_many_checkouts');
    await phone.tap(find.text('Pay €90.00 incl. VAT'));
    expect(find.textContaining('Too many card checkouts'), findsOneWidget);
    await phone.close();
  });
}
