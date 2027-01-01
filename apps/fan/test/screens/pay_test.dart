import 'dart:async';

import 'package:fan/app/card_sheet.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';

const _dropped =
    "The payment didn't go through and nothing was charged. The seats are back on sale.";

/// The basket with the payment started, as after "Pay".
Future<Phone> _paying(
  WidgetTester tester, {
  String provider = 'stripe',
  bool ready = true,
}) async {
  phoneSize(tester);
  final phone = Phone(tester)
    ..holding(['C-1-10'])
    ..payable(provider: provider)
    ..sells();
  phone.card.ready = ready;
  await phone.open();
  await phone.tap(find.text('Your seats'));
  await phone.tap(find.text('Pay €45.00 incl. VAT'));
  return phone;
}

void main() {
  testWidgets('a paid card sheet ends with the tickets', (tester) async {
    final phone = await _paying(tester);
    await phone.tap(find.text('Pay €45.00'));
    await phone.wait(const Duration(seconds: 2));
    expect(phone.card.secrets, ['pi_1_secret_x']);
    expect(phone.server.count(confirmedRoute), 1);
    expect(find.text('Your tickets are ready.'), findsOneWidget);
    expect(phone.wallet.entry(showId)!.tickets.single.id, 't1');
    await phone.close();
  });

  testWidgets('a closed card sheet keeps the countdown', (tester) async {
    final phone = await _paying(tester);
    phone.card.answer = () async => false;
    await phone.tap(find.text('Pay €45.00'));
    expect(find.textContaining('Paying · '), findsOneWidget);
    expect(find.text('Pay €45.00'), findsOneWidget);
    expect(phone.server.count(confirmedRoute), 0);
    await phone.close();
  });

  testWidgets('a refused card is said in the words of the sheet', (
    tester,
  ) async {
    final phone = await _paying(tester);
    phone.card.answer = () async => throw const CardRefused('No funds.');
    await phone.tap(find.text('Pay €45.00'));
    expect(find.textContaining('No funds. Your seats stay'), findsOneWidget);
    await phone.close();
  });

  testWidgets('a hold that runs out under the open sheet is said', (
    tester,
  ) async {
    final phone = await _paying(tester);
    final sheet = Completer<bool>();
    phone.card.answer = () => sheet.future;
    await phone.tap(find.text('Pay €45.00'));
    phone.server.fail(mineRoute, 404);
    await phone.wait(const Duration(minutes: 6));
    sheet.complete(true);
    await phone.settle();
    expect(find.text(_dropped), findsOneWidget);
    expect(phone.server.count(confirmedRoute), 0);
    await phone.close();
  });

  testWidgets('a sheet that fails after the hold ran out is not a refusal', (
    tester,
  ) async {
    final phone = await _paying(tester);
    final sheet = Completer<bool>();
    phone.card.answer = () => sheet.future;
    await phone.tap(find.text('Pay €45.00'));
    phone.server.fail(mineRoute, 404);
    await phone.wait(const Duration(minutes: 6));
    sheet.completeError(const CardRefused('Something went wrong.'));
    await phone.settle();
    expect(find.text(_dropped), findsOneWidget);
    expect(find.textContaining('Something went wrong'), findsNothing);
    await phone.close();
  });

  testWidgets('the sheet closes once even an extended hold is over', (
    tester,
  ) async {
    final phone = await _paying(tester);
    await phone.tap(find.text('Pay €45.00'));
    final closesIn = phone.card.closings.single;
    // Five minutes to pay, plus the two the server adds for a slow bank screen.
    expect(closesIn, greaterThan(const Duration(minutes: 7)));
    expect(closesIn, lessThan(const Duration(minutes: 8)));
    await phone.close();
  });

  testWidgets('a lost connection in the sheet is said in the app language', (
    tester,
  ) async {
    final phone = await _paying(tester);
    phone.card.answer = () async => throw const CardUnreachable();
    await phone.tap(find.text('Pay €45.00'));
    expect(find.textContaining("didn't reach the payment"), findsOneWidget);
    expect(find.text('Pay €45.00'), findsOneWidget);
    await phone.close();
  });

  testWidgets('coming back from the sheet does not lose the payment', (
    tester,
  ) async {
    final phone = await _paying(tester);
    final sheet = Completer<bool>();
    phone.card.answer = () => sheet.future;
    await phone.tap(find.text('Pay €45.00'));
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    sheet.complete(true);
    await phone.wait(const Duration(seconds: 2));
    expect(find.text('Your tickets are ready.'), findsOneWidget);
    await phone.close();
  });

  testWidgets('the stub server never opens the card sheet', (tester) async {
    final phone = await _paying(tester, provider: 'stub');
    phone.server.on('POST /stub/intents/pi_1/authorize', null, status: 204);
    await phone.tap(find.text('Pay with the test stub'));
    await phone.wait(const Duration(seconds: 2));
    expect(phone.card.secrets, isEmpty);
    expect(find.text('Your tickets are ready.'), findsOneWidget);
    await phone.close();
  });

  testWidgets('a build without a key says so', (tester) async {
    final phone = await _paying(tester, ready: false);
    expect(
      find.text('Card payment is not set up in this build'),
      findsOneWidget,
    );
    await phone.close();
  });

  testWidgets('killed after the card went through, it resumes to the ticket', (
    tester,
  ) async {
    phoneSize(tester);
    final phone = Phone(tester)
      ..holding(['C-1-10'], status: 'paying')
      ..payable(status: 'requires_capture')
      ..sells();
    phone.store.values['paying.$showId'] = '1';
    await phone.open();
    await phone.wait(const Duration(seconds: 2));
    expect(find.text('Your tickets are ready.'), findsOneWidget);
    expect(phone.card.secrets, isEmpty);
    expect(phone.store.values, isNot(contains('paying.$showId')));
    await phone.close();
  });

  testWidgets('killed while paying and swept meanwhile, it says so', (
    tester,
  ) async {
    phoneSize(tester);
    final phone = Phone(tester);
    phone.store.values['paying.$showId'] = '1';
    await phone.open();
    expect(find.text(_dropped), findsOneWidget);
    expect(phone.store.values, isNot(contains('paying.$showId')));
    await phone.close();
  });
}
