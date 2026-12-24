import 'package:fan/core/models.dart';
import 'package:fan/core/wallet.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../core/fakes.dart';
import 'fakes.dart';

const _ticket = Ticket(id: 't1', label: 'C-1-07', door: 2, qr: 't1.sig');

Future<Phone> _saved(WidgetTester tester) async {
  phoneSize(tester);
  final phone = Phone(tester);
  await phone.prepare();
  await phone.wallet.save(
    'demo',
    'fan-1',
    [_ticket],
    show: WalletShow(
      'Night of Strings',
      'Stadthalle',
      DateTime.utc(2027, 7, 2, 18),
    ),
  );
  return phone;
}

void main() {
  testWidgets('opens from disk without a network, down to the QR', (
    tester,
  ) async {
    final phone = await _saved(tester);
    phone.server.offline = true;
    await phone.open();
    await phone.tap(find.byTooltip('Your tickets'));
    expect(find.text('Night of Strings'), findsOneWidget);
    expect(
      find.textContaining("Can't reach the ticket server"),
      findsOneWidget,
    );

    await phone.tap(find.text('C · Row A · Seat 7'));
    expect(find.byType(QrImageView), findsOneWidget);
    expect(find.text('Show this at Door 2'), findsOneWidget);
    expect(phone.light.calls, ['full']);

    await tester.pageBack();
    await phone.settle();
    expect(phone.light.calls, ['full', 'restore']);
    await phone.close();
  });

  testWidgets('takes the server list once it answers', (tester) async {
    phoneSize(tester);
    final phone = Phone(tester);
    phone.server.on(ticketsRoute, [ticketJson('t9')]);
    await phone.open();
    await phone.tap(find.byTooltip('Your tickets'));
    expect(find.text('C · Row A · Seat 7'), findsOneWidget);
    expect(find.text('Night of Strings'), findsOneWidget);
    await phone.close();
  });

  testWidgets('says when there are none', (tester) async {
    phoneSize(tester);
    final phone = Phone(tester);
    await phone.open();
    await phone.tap(find.byTooltip('Your tickets'));
    expect(find.text('No tickets on this phone yet.'), findsOneWidget);
    await phone.close();
  });
}
