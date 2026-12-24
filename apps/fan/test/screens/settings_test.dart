import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../core/fakes.dart';
import 'fakes.dart';

const exportRoute = 'GET /fans/me/export';
const deleteRoute = 'DELETE /fans/me';
const warning =
    'Unused tickets stop working and are removed from this phone. '
    'Order records stay under a random id. You cannot undo this.';

Future<Phone> _settings(WidgetTester tester) async {
  phoneSize(tester);
  final phone = Phone(tester);
  await phone.prepare();
  await phone.wallet.save(showId, 'fan-1', []);
  await phone.open();
  await phone.tap(find.byTooltip('Settings'));
  return phone;
}

Future<void> _delete(Phone phone) async {
  await phone.tap(find.text('Delete my data'));
  await phone.tap(find.text('Yes, delete it'));
}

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

  testWidgets('deleting asks first, and keeping changes nothing', (
    tester,
  ) async {
    final phone = await _settings(tester);
    await phone.tap(find.text('Delete my data'));
    expect(find.text('Delete your data?'), findsOneWidget);
    expect(find.text(warning), findsOneWidget);

    await phone.tap(find.text('Keep it'));
    expect(phone.server.count(deleteRoute), 0);
    expect(phone.wallet.entries, hasLength(1));
    await phone.close();
  });

  testWidgets('deleting removes the tickets and the guest', (tester) async {
    final phone = await _settings(tester);
    phone.server.on(deleteRoute, null, status: 204);
    final guests = phone.server.count('POST /fans/me');

    await _delete(phone);

    expect(find.text('Your data is deleted.'), findsOneWidget);
    expect(phone.wallet.entries, isEmpty);
    expect(phone.store.values, isEmpty);
    expect(phone.server.count('POST /fans/me'), guests);

    await phone.tap(find.byType(BackButton));
    expect(find.text('Night of Strings'), findsOneWidget);
    await phone.close();
  });

  for (final (name, status, error, text, left) in [
    (
      'a running payment keeps the tickets',
      409,
      'paying',
      'A payment is running. Try again in a minute.',
      1,
    ),
    (
      'an unknown guest loses the tickets',
      401,
      null,
      'The ticket server has nothing stored for this phone.',
      0,
    ),
  ]) {
    testWidgets(name, (tester) async {
      final phone = await _settings(tester);
      phone.server.fail(deleteRoute, status, error);
      await _delete(phone);
      expect(find.text(text), findsOneWidget);
      expect(phone.wallet.entries, hasLength(left));
      await phone.close();
    });
  }

  testWidgets('no answer keeps the tickets', (tester) async {
    final phone = await _settings(tester);
    await _delete(phone);
    expect(
      find.text('The ticket server did not answer. Try again.'),
      findsOneWidget,
    );
    expect(phone.wallet.entries, hasLength(1));
    await phone.close();
  });

  testWidgets('a second tap sends no second request', (tester) async {
    final phone = await _settings(tester);
    final answer = Completer<void>();
    phone.server.routes[exportRoute] = (_) async {
      await answer.future;
      return reply({'id': 'fan-1'});
    };

    await phone.tap(find.text('Download my data'));
    await phone.tap(find.text('Download my data'));
    await phone.tap(find.text('Delete my data'));

    expect(phone.server.count(exportRoute), 1);
    expect(find.text('Delete your data?'), findsNothing);
    answer.complete();
    await phone.settle();
    await phone.close();
  });

  testWidgets('the export is handed over as a file and then removed', (
    tester,
  ) async {
    final phone = await _settings(tester);
    phone.server.on(exportRoute, {'id': 'fan-1'});

    await phone.tap(find.text('Download my data'));

    expect(phone.share.files.single.path, endsWith('my-ticket-data.json'));
    expect(phone.share.texts.single, '{"id":"fan-1"}');
    expect(phone.share.files.single.existsSync(), isFalse);
    expect(find.text('Saved as my-ticket-data.json.'), findsOneWidget);
    await phone.close();
  });

  testWidgets('a closed share sheet says nothing', (tester) async {
    final phone = await _settings(tester);
    phone.share.taken = false;
    phone.server.on(exportRoute, {'id': 'fan-1'});

    await phone.tap(find.text('Download my data'));

    expect(phone.share.files.single.existsSync(), isFalse);
    expect(find.textContaining('Saved as'), findsNothing);
    await phone.close();
  });

  testWidgets('German at 200% text: your data fits', (tester) async {
    phoneSize(tester);
    final phone = Phone(tester);
    await phone.open(locale: const Locale('de'), textScale: 2);
    phone.server.fail(deleteRoute, 409, 'paying');
    await phone.tap(find.byTooltip('Einstellungen'));
    await tester.scrollUntilVisible(find.text('Meine Daten löschen'), 100);
    await phone.tap(find.text('Meine Daten löschen'));
    expect(tester.takeException(), isNull);
    await phone.tap(find.text('Ja, löschen'));
    expect(tester.takeException(), isNull);
    await phone.close();
  });
}
