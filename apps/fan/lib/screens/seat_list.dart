import 'package:flutter/material.dart';

import '../app/money.dart';
import '../app/show_session.dart';
import '../core/models.dart';
import '../l10n/app_localizations.dart';
import 'seat_legend.dart';
import 'seat_painter.dart';

/// The same seats as buttons, for screen readers and large text.
class SeatList extends StatelessWidget {
  const SeatList({super.key, required this.session});

  final ShowSession session;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final rows = <(String, int), List<(Seat, SeatPlace)>>{};
    for (final seat in session.map.seats) {
      final place = SeatPlace.parse(seat.label);
      rows.putIfAbsent((place.section, place.rowIndex), () => []).add((
        seat,
        place,
      ));
    }
    final keys = rows.keys.toList();
    return ListView.builder(
      key: const Key('seat-list'),
      padding: const EdgeInsets.all(16),
      itemCount: keys.length,
      itemBuilder: (context, i) {
        final seats = rows[keys[i]]!;
        final (section, _) = keys[i];
        final row = seats.first.$2.row;
        return Padding(
          padding: const EdgeInsets.only(bottom: 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Semantics(
                header: true,
                child: Text(
                  '$section · ${l.rowName(row)}',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final (seat, place) in seats) _button(l, seat, place),
                ],
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _button(AppLocalizations l, Seat seat, SeatPlace place) {
    final look = session.lookOf(seat.id);
    void pick() => session.toggle(seat.id);
    return Semantics(
      key: Key('seat-${seat.label}'),
      button: true,
      excludeSemantics: true,
      label: l.seatFull(
        place.section,
        place.row,
        '${place.number}',
        euros(l.localeName, seat.priceCents),
        stateName(l, look),
      ),
      onTap: pick,
      child: OutlinedButton.icon(
        onPressed: pick,
        icon: SeatMark(look),
        label: Text('${place.number}'),
      ),
    );
  }
}
