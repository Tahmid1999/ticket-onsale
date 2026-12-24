import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';

void main() {
  testWidgets('choosing a language changes the app and is kept', (
    tester,
  ) async {
    phoneSize(tester);
    final phone = Phone(tester);
    await phone.open();
    await phone.tap(find.byTooltip('Settings'));
    await phone.tap(find.text('Deutsch'));
    expect(find.text('Einstellungen'), findsOneWidget);
    expect(phone.language.value, const Locale('de'));

    await phone.tap(find.text('Wie das Handy'));
    expect(find.text('Settings'), findsOneWidget);
    expect(phone.language.value, isNull);
    await phone.close();
  });

  testWidgets('shows the licences', (tester) async {
    phoneSize(tester);
    final phone = Phone(tester);
    await phone.open();
    await phone.tap(find.byTooltip('Settings'));
    await phone.tap(find.text('Licences'));
    expect(find.byType(LicensePage), findsOneWidget);
    await phone.close();
  });
}
