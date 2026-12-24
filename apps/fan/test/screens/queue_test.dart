import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../core/fakes.dart';
import 'fakes.dart';

void main() {
  testWidgets('goes from joining to the seats', (tester) async {
    phoneSize(tester);
    final phone = Phone(tester);
    await phone.open();
    await phone.tap(find.text('Join the queue'));
    expect(find.text('40'), findsOneWidget);
    expect(find.textContaining('about 2 min'), findsWidgets);

    phone.admit();
    await tester.pump(const Duration(seconds: 3));
    await phone.settle();
    expect(find.byKey(const Key('hall')), findsOneWidget);
    await phone.close();
  });

  testWidgets('a lost place can be joined again', (tester) async {
    final phone = Phone(tester)..server.fail(meRoute, 404);
    await phone.open();
    await phone.tap(find.text('Join the queue'));
    expect(find.textContaining('You lost your place'), findsOneWidget);

    phone.server.on(meRoute, {'state': 'waiting', 'aheadOf': 7, 'etaSec': 30});
    await phone.tap(find.text('Join again'));
    expect(find.text('7'), findsOneWidget);
    await phone.close();
  });

  testWidgets('says when the show is over', (tester) async {
    final phone = Phone(tester)..server.fail(meRoute, 404, 'show_ended');
    await phone.open();
    await phone.tap(find.text('Join the queue'));
    expect(find.text('This show has ended.'), findsOneWidget);
    expect(find.text('Join again'), findsNothing);
    await phone.close();
  });

  testWidgets('reads the place out only when it has moved a lot', (
    tester,
  ) async {
    final phone = Phone(tester);
    await phone.open();
    await phone.tap(find.text('Join the queue'));
    String spoken() => tester
        .widget<Semantics>(find.byKey(const Key('queue-announcement')))
        .properties
        .label!;
    final first = spoken();

    phone.server.on(meRoute, {
      'state': 'waiting',
      'aheadOf': 39,
      'etaSec': 117,
    });
    await tester.pump(const Duration(seconds: 3));
    await phone.settle();
    expect(find.text('39'), findsOneWidget);
    expect(spoken(), first);

    phone.server.on(meRoute, {'state': 'waiting', 'aheadOf': 20, 'etaSec': 60});
    await tester.pump(const Duration(seconds: 3));
    await phone.settle();
    expect(spoken(), contains('20'));
    await phone.close();
  });

  testWidgets('the socket carries the cookie and follows a new guest', (
    tester,
  ) async {
    final phone = Phone(tester);
    await phone.open();
    await phone.tap(find.text('Join the queue'));
    expect(phone.handshakes.single, {'cookie': 'to_fan=first'});
    expect(phone.sockets.single.watched, [showId]);

    phone.server.routes[meRoute] = (_) => reply(
      {'state': 'waiting', 'aheadOf': 3, 'etaSec': 9},
      headers: {'set-cookie': 'to_fan=second; Path=/'},
    );
    await tester.pump(const Duration(seconds: 3));
    await phone.settle();
    expect(phone.handshakes.last, {'cookie': 'to_fan=second'});
    expect(phone.sockets, hasLength(2));
    expect(phone.sockets.last.watched, [showId]);
    await phone.close();
  });

  testWidgets('an expired guest gets a new live socket', (tester) async {
    phoneSize(tester);
    final phone = Phone(tester);
    await phone.open();
    await phone.tap(find.text('Join the queue'));
    phone.server.routes['POST /fans/me'] = (_) => reply(
      {'id': 'fan-2', 'displayName': 'Guest 0002'},
      headers: {'set-cookie': 'to_fan=second; Path=/'},
    );
    phone.server.fail(meRoute, 401);

    await tester.pump(const Duration(seconds: 3));
    await phone.settle();

    expect(phone.handshakes.last['cookie'], 'to_fan=second');
    expect(phone.sockets.last.watched, [showId]);
    await phone.close();
  });
}
