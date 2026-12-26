import 'package:fan/core/live_socket.dart';
import 'package:fan/core/models.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';

void main() {
  testWidgets('the list picks the same seat as the map', (tester) async {
    phoneSize(tester);
    final phone = Phone(tester);
    await phone.toSeats();
    await phone.tapSeat('C-1-10');
    expect(find.text('Hold 1 seat · €45.00'), findsOneWidget);

    await phone.tap(find.text('List'));
    final list = find.byKey(const Key('seat-list'));
    final seat = find.byKey(const Key('seat-C-1-10'));
    await tester.scrollUntilVisible(
      seat,
      300,
      scrollable: find.descendant(of: list, matching: find.byType(Scrollable)),
    );
    expect(
      find.bySemanticsLabel('C, row A, seat 10, €45.00, picked'),
      findsOneWidget,
    );
    await phone.tap(seat);
    expect(find.text('Hold 1 seat · €45.00'), findsNothing);
    await phone.close();
  });

  testWidgets('a seat sold under the finger is dropped and said', (
    tester,
  ) async {
    phoneSize(tester);
    final phone = Phone(tester);
    await phone.toSeats();
    await phone.tapSeat('C-1-10');

    phone.sockets.single.push(
      const LiveSeats(SeatsMessage(showId, 1, 2, {'C-1-10': SeatStatus.sold})),
    );
    await phone.settle();
    expect(find.text('Someone just took C, row A, seat 10.'), findsOneWidget);
    expect(find.text('Hold 1 seat · €45.00'), findsNothing);

    await phone.tapSeat('C-1-10');
    expect(find.text('C, row A, seat 10 is sold.'), findsOneWidget);
    await phone.close();
  });

  testWidgets('holds no more than six seats', (tester) async {
    phoneSize(tester);
    final phone = Phone(tester);
    await phone.toSeats();
    for (var n = 7; n <= 13; n++) {
      await phone.tapSeat('C-1-${'$n'.padLeft(2, '0')}');
    }
    expect(find.text('6 seats is the most one fan can hold.'), findsOneWidget);
    expect(find.textContaining('Hold 6 seats'), findsOneWidget);
    await phone.close();
  });

  testWidgets('holding leads on to the held seats', (tester) async {
    phoneSize(tester);
    final phone = Phone(tester);
    await phone.toSeats();
    await phone.tapSeat('C-1-10');
    phone.server.on(holdRoute, {
      'holdId': 'h1',
      'seatIds': ['C-1-10'],
      'heldUntil': '2099-01-01T00:00:00Z',
    }, status: 201);

    await phone.tap(find.text('Hold 1 seat · €45.00'));
    expect(phone.server.requests.last.headers['x-admission'], isNotEmpty);
    await phone.tap(find.text('Your seats'));
    await phone.tap(find.text('Let these seats go'));
    expect(phone.server.count('DELETE /holds/h1'), 1);
    await phone.close();
  });

  testWidgets('a seat someone else was quicker for is said', (tester) async {
    phoneSize(tester);
    final phone = Phone(tester);
    await phone.toSeats();
    await phone.tapSeat('C-1-10');
    phone.server.fail(holdRoute, 409, 'taken');

    await phone.tap(find.text('Hold 1 seat · €45.00'));
    expect(find.textContaining('Someone got that seat first'), findsOneWidget);
    await phone.close();
  });

  testWidgets('loads the map again when the app comes back', (tester) async {
    final phone = Phone(tester);
    await phone.toSeats();
    final before = phone.server.count(seatsRoute);
    final mine = phone.server.count(mineRoute);

    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await phone.settle();
    expect(phone.server.count(seatsRoute), before + 1);
    expect(phone.server.count(mineRoute), greaterThan(mine));
    await phone.close();
  });
}
