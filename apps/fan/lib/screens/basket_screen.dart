import 'dart:async';

import 'package:flutter/material.dart';

import '../app/money.dart';
import '../app/routes.dart';
import '../app/show_session.dart';
import '../core/checkout.dart';
import '../core/models.dart';
import '../l10n/app_localizations.dart';
import 'notice.dart';
import 'pay_section.dart';
import 'seat_painter.dart';

/// Notices about the purchase; the others belong to the seat map.
const _kinds = {
  NoticeKind.network,
  NoticeKind.released,
  NoticeKind.expired,
  NoticeKind.activeHold,
  NoticeKind.payDropped,
  NoticeKind.checkouts,
  NoticeKind.declined,
  NoticeKind.cardOffline,
};

class BasketScreen extends StatefulWidget {
  const BasketScreen({super.key, required this.session});

  final ShowSession session;

  @override
  State<BasketScreen> createState() => _BasketScreenState();
}

class _BasketScreenState extends State<BasketScreen> {
  late final Timer _tick;

  ShowSession get _session => widget.session;

  @override
  void initState() {
    super.initState();
    // The prices come with the seat map, which is not loaded after a restart.
    _session.openSeats();
    _tick = Timer.periodic(
      const Duration(milliseconds: 500),
      (_) => setState(() {}),
    );
  }

  @override
  void dispose() {
    _tick.cancel();
    super.dispose();
  }

  Future<void> _release() async {
    final navigator = Navigator.of(context);
    await _session.release();
    if (mounted && _session.checkout.state is NoHold) navigator.pop();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(l.yourSeats)),
      body: SafeArea(
        child: ListenableBuilder(
          listenable: _session,
          builder: (context, _) {
            final notice = _session.notice;
            return ListView(
              padding: const EdgeInsets.all(20),
              children: [
                if (notice != null && _kinds.contains(notice.kind))
                  Padding(
                    padding: const EdgeInsets.only(bottom: 16),
                    child: Semantics(
                      liveRegion: true,
                      child: Text(noticeText(l, notice)),
                    ),
                  ),
                ..._body(l),
              ],
            );
          },
        ),
      ),
    );
  }

  List<Widget> _body(AppLocalizations l) {
    switch (_session.checkout.state) {
      case CheckoutLoading():
        return [Text(l.lookingUp)];
      case CheckoutOffline():
        return [
          Text(l.serverDown),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _session.checkout.resume,
            child: Text(l.retry),
          ),
        ];
      case NoHold():
        return [
          if (_session.notice == null) Text(l.noHold),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: () => Navigator.of(context).pop(),
            child: Text(l.again),
          ),
        ];
      case AwaitingTicket():
        return [
          const LinearProgressIndicator(),
          const SizedBox(height: 16),
          Semantics(liveRegion: true, child: Text(l.waiting)),
        ];
      case Ticketed():
        return [
          Semantics(liveRegion: true, child: Text(l.ticketsReady)),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: () => openWallet(context, replace: true),
            child: Text(l.ticketsHeading),
          ),
        ];
      case Held(:final hold):
        return _held(l, hold, null);
      case Paying(:final hold, :final payment):
        return _held(l, hold, payment);
    }
  }

  List<Widget> _held(AppLocalizations l, Hold hold, Payment? payment) {
    final theme = Theme.of(context).textTheme;
    final left = _session.checkout.remaining;
    final seconds = (left.inMilliseconds / 1000).ceil();
    final time =
        '${seconds ~/ 60}:${(seconds % 60).toString().padLeft(2, '0')}';
    final byId = {for (final s in _session.map.seats) s.id: s};
    final seats = [for (final id in hold.seatIds) ?byId[id]];
    final total = seats.fold(0, (sum, s) => sum + s.priceCents);
    String money(int cents) => euros(l.localeName, cents);

    return [
      Text(
        payment == null ? l.yoursLeft(time) : l.payingLeft(time),
        style: theme.titleLarge,
      ),
      if (seconds > 0 && seconds <= 60)
        Semantics(liveRegion: true, child: Text(l.oneMinute)),
      const SizedBox(height: 16),
      if (seats.isEmpty)
        Text(l.loadingShow)
      else ...[
        for (final seat in seats) _line(l, seat, money),
        const Divider(),
        Text(l.total(money(total)), style: theme.titleMedium),
        Text(l.vat(money(vatCents(seats.map((s) => s.priceCents))))),
        const SizedBox(height: 24),
        if (payment == null) ...[
          FilledButton(
            onPressed: _session.busy ? null : _session.startPayment,
            child: Text(l.payTotalVat(money(total))),
          ),
          const SizedBox(height: 8),
          OutlinedButton(
            onPressed: _session.busy ? null : _release,
            child: Text(l.release),
          ),
        ] else
          PaySection(session: _session, payment: payment, total: money(total)),
      ],
    ];
  }

  // A wrap, so the price moves under the seat when the text is large.
  Widget _line(AppLocalizations l, Seat seat, String Function(int) money) {
    final place = SeatPlace.parse(seat.label);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Wrap(
        alignment: WrapAlignment.spaceBetween,
        spacing: 16,
        children: [
          Text(l.seatShort(place.section, place.row, '${place.number}')),
          Text(money(seat.priceCents)),
        ],
      ),
    );
  }
}
