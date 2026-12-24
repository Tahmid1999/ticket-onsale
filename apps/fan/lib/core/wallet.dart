import 'dart:convert';

import 'package:hive_ce/hive.dart';

import 'api.dart';
import 'api_error.dart';
import 'models.dart';

/// What a ticket screen says about the show when there is no network.
class WalletShow {
  const WalletShow(this.title, this.venueName, this.startsAt);

  final String title;
  final String venueName;
  final DateTime startsAt;
}

class WalletEntry {
  const WalletEntry({
    required this.showId,
    required this.owner,
    required this.tickets,
    this.show,
  });

  final String showId;

  /// The guest the tickets belong to. A new cookie is a new guest, who owns nothing.
  final String owner;
  final WalletShow? show;
  final List<Ticket> tickets;
}

/// Tickets on disk, one entry per show, so they open at the door without a signal.
class Wallet {
  Wallet(this._box);

  final Box<String> _box;

  List<WalletEntry> get entries => [
    for (final key in _box.keys) entry(key as String)!,
  ];

  WalletEntry? entry(String showId) {
    final text = _box.get(showId);
    if (text == null) return null;
    final json = jsonDecode(text) as Json;
    final show = json['show'] as Json?;
    return WalletEntry(
      showId: showId,
      owner: json['owner'] as String,
      show: show == null
          ? null
          : WalletShow(
              show['title'] as String,
              show['venueName'] as String,
              DateTime.parse(show['startsAt'] as String),
            ),
      tickets: [
        for (final t in json['tickets'] as List) Ticket.fromJson(t as Json),
      ],
    );
  }

  Future<void> save(
    String showId,
    String owner,
    List<Ticket> tickets, {
    WalletShow? show,
  }) {
    final kept = show ?? entry(showId)?.show;
    return _box.put(
      showId,
      jsonEncode({
        'owner': owner,
        if (kept != null)
          'show': {
            'title': kept.title,
            'venueName': kept.venueName,
            'startsAt': kept.startsAt.toIso8601String(),
          },
        'tickets': [for (final t in tickets) t.toJson()],
      }),
    );
  }

  /// Replaces one show's tickets with the server's list. False, with everything kept,
  /// when the server could not be asked.
  Future<bool> refresh(Api api, String showId) async {
    final Fan fan;
    final List<Ticket> tickets;
    try {
      await api.ensureFan();
      tickets = await api.myTickets(showId);
      // Asked afterwards: the guest may have expired and been replaced just now.
      fan = await api.ensureFan();
    } on ApiFailure {
      return false;
    }
    if (tickets.isNotEmpty) {
      await save(showId, fan.id, tickets);
    } else if (entry(showId)?.owner == fan.id) {
      // Refunded. An empty list for a different guest says nothing about these.
      await _box.delete(showId);
    }
    return true;
  }

  Future<void> clear() => _box.clear();
}
