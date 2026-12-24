import 'package:flutter/material.dart';

import '../app/show_session.dart';
import '../core/checkout.dart';
import '../l10n/app_localizations.dart';
import 'seat_painter.dart';

/// Placeholder until paying is built: the held seats and a way to give them back.
class BasketScreen extends StatelessWidget {
  const BasketScreen({super.key, required this.session});

  final ShowSession session;

  Future<void> _release(BuildContext context) async {
    final navigator = Navigator.of(context);
    await session.release();
    if (context.mounted) navigator.pop();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(l.yourSeats)),
      body: ListenableBuilder(
        listenable: session,
        builder: (context, _) {
          final state = session.checkout.state;
          final ids = switch (state) {
            Held(:final hold) || Paying(:final hold) => hold.seatIds,
            _ => const <String>[],
          };
          return ListView(
            padding: const EdgeInsets.all(20),
            children: [
              for (final place in session.labelsOf(ids).map(SeatPlace.parse))
                Text(l.seatShort(place.section, place.row, '${place.number}')),
              const SizedBox(height: 16),
              if (state is Held)
                OutlinedButton(
                  onPressed: () => _release(context),
                  child: Text(l.release),
                ),
            ],
          );
        },
      ),
    );
  }
}
