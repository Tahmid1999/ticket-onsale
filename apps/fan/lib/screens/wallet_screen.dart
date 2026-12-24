import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/dates.dart';
import '../app/providers.dart';
import '../app/routes.dart';
import '../core/api_error.dart';
import '../core/models.dart';
import '../core/wallet.dart';
import '../l10n/app_localizations.dart';
import 'seat_painter.dart';

class WalletScreen extends ConsumerStatefulWidget {
  const WalletScreen({super.key});

  @override
  ConsumerState<WalletScreen> createState() => _WalletScreenState();
}

class _WalletScreenState extends ConsumerState<WalletScreen> {
  late final Wallet _wallet = ref.read(walletProvider);
  late List<WalletEntry> _entries = _wallet.entries;
  bool _offline = false;

  @override
  void initState() {
    super.initState();
    unawaited(_refresh());
  }

  // What is on disk shows at once; the server's list replaces it when it answers.
  Future<void> _refresh() async {
    final api = ref.read(apiProvider);
    final shows = {for (final e in _entries) e.showId};
    var offline = false;
    // Asked for even when nothing is saved for it yet.
    try {
      shows.add(await api.demoShowId());
    } on ApiFailure {
      offline = true;
    }
    for (final id in shows) {
      if (!await _wallet.refresh(api, id)) {
        offline = true;
        continue;
      }
      final entry = _wallet.entry(id);
      if (entry == null || entry.show != null) continue;
      try {
        final show = await api.getShow(id);
        await _wallet.save(
          id,
          entry.owner,
          entry.tickets,
          show: WalletShow(show.title, show.venueName, show.startsAt),
        );
      } on ApiFailure {
        // The tickets show without the title until next time.
      }
    }
    if (!mounted) return;
    setState(() {
      _entries = _wallet.entries;
      _offline = offline;
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(l.ticketsHeading)),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            if (_offline)
              Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: Semantics(
                  liveRegion: true,
                  child: Text(l.walletOffline),
                ),
              ),
            if (_entries.isEmpty) Text(l.noTickets),
            for (final entry in _entries) ..._show(l, entry),
            if (_entries.isNotEmpty) ...[
              const SizedBox(height: 16),
              Text(l.saved, style: Theme.of(context).textTheme.bodySmall),
            ],
          ],
        ),
      ),
    );
  }

  List<Widget> _show(AppLocalizations l, WalletEntry entry) {
    final theme = Theme.of(context).textTheme;
    final show = entry.show;
    return [
      if (show != null) ...[
        Semantics(
          header: true,
          child: Text(show.title, style: theme.titleLarge),
        ),
        Text(l.showMeta(show.venueName, showDate(l.localeName, show.startsAt))),
        const SizedBox(height: 8),
      ],
      for (final ticket in entry.tickets) _ticket(l, ticket, show),
    ];
  }

  Widget _ticket(AppLocalizations l, Ticket ticket, WalletShow? show) {
    final place = SeatPlace.parse(ticket.label);
    return Card(
      margin: const EdgeInsets.symmetric(vertical: 4),
      child: ListTile(
        title: Text(l.seatBig(place.section, place.row, '${place.number}')),
        subtitle: Text(l.showAt(ticket.door)),
        trailing: const Icon(Icons.qr_code_2),
        onTap: () => openTicket(context, ticket, show),
      ),
    );
  }
}
