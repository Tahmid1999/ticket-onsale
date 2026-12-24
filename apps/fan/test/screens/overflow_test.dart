import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../core/fakes.dart';
import 'fakes.dart';

Future<Phone> _german(WidgetTester tester) async {
  phoneSize(tester, const Size(360, 640));
  return Phone(tester);
}

/// Scrolls to the end, so rows further down are laid out too.
Future<void> _scroll(WidgetTester tester) async {
  await tester.drag(find.byType(ListView).last, const Offset(0, -2000));
  await tester.pump(const Duration(milliseconds: 300));
  expect(tester.takeException(), isNull);
}

void main() {
  testWidgets('German at 200% text fits a 360 px phone', (tester) async {
    final phone = await _german(tester);
    await phone.open(locale: const Locale('de'), textScale: 2);
    expect(tester.takeException(), isNull);

    await phone.tap(find.text('Anstellen'));
    expect(tester.takeException(), isNull);

    phone.admit();
    await tester.pump(const Duration(seconds: 3));
    await phone.settle();
    expect(tester.takeException(), isNull);

    await phone.tapSeat('C-1-10');
    expect(tester.takeException(), isNull);

    await phone.tap(find.text('Liste'));
    expect(tester.takeException(), isNull);
    await phone.close();
  });

  testWidgets('German at 200% text: basket and payment fit', (tester) async {
    final phone = await _german(tester);
    phone
      ..holding(['C-1-10', 'C-1-11'])
      ..payable(seats: ['C-1-10', 'C-1-11']);
    await phone.open(locale: const Locale('de'), textScale: 2);
    await phone.tap(find.text('Deine Plätze'));
    await _scroll(tester);

    await phone.tap(find.textContaining('inkl. MwSt. bezahlen'));
    await _scroll(tester);
    await phone.close();
  });

  testWidgets('German at 200% text: wallet, ticket and settings fit', (
    tester,
  ) async {
    final phone = await _german(tester);
    phone.server.on(ticketsRoute, [ticketJson('t1')]);
    await phone.open(locale: const Locale('de'), textScale: 2);
    expect(tester.takeException(), isNull);

    await phone.tap(find.byTooltip('Deine Tickets'));
    expect(tester.takeException(), isNull);
    await phone.tap(find.byIcon(Icons.qr_code_2));
    expect(tester.takeException(), isNull);
    await phone.tap(find.byType(BackButton));
    await phone.tap(find.byType(BackButton));

    await phone.tap(find.byTooltip('Einstellungen'));
    expect(tester.takeException(), isNull);
    await phone.close();
  });
}
