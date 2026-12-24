import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';

void main() {
  testWidgets('German at 200% text fits a 360 px phone', (tester) async {
    phoneSize(tester, const Size(360, 640));
    final phone = Phone(tester);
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
}
