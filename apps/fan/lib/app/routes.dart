import 'package:flutter/material.dart';

import '../core/models.dart';
import '../core/wallet.dart';
import '../screens/basket_screen.dart';
import '../screens/queue_screen.dart';
import '../screens/seats_screen.dart';
import '../screens/settings_screen.dart';
import '../screens/ticket_screen.dart';
import '../screens/wallet_screen.dart';
import 'show_session.dart';

Route<void> _page(Widget screen) =>
    MaterialPageRoute<void>(builder: (_) => screen);

void openQueue(
  BuildContext context,
  ShowSession session,
  Show show, {
  bool replace = false,
}) {
  final route = _page(QueueScreen(session: session, show: show));
  final navigator = Navigator.of(context);
  replace ? navigator.pushReplacement(route) : navigator.push(route);
}

void openSeats(
  BuildContext context,
  ShowSession session,
  Show show, {
  bool replace = false,
}) {
  final route = _page(SeatsScreen(session: session, show: show));
  final navigator = Navigator.of(context);
  replace ? navigator.pushReplacement(route) : navigator.push(route);
}

void openBasket(BuildContext context, ShowSession session) =>
    Navigator.of(context).push(_page(BasketScreen(session: session)));

void openWallet(BuildContext context, {bool replace = false}) {
  final route = _page(const WalletScreen());
  final navigator = Navigator.of(context);
  replace ? navigator.pushReplacement(route) : navigator.push(route);
}

void openTicket(BuildContext context, Ticket ticket, WalletShow? show) =>
    Navigator.of(context).push(_page(TicketScreen(ticket: ticket, show: show)));

Future<void> openSettings(BuildContext context) =>
    Navigator.of(context).push(_page(const SettingsScreen()));
