import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../app/dates.dart';
import '../app/providers.dart';
import '../app/screen_light.dart';
import '../core/models.dart';
import '../core/wallet.dart';
import '../l10n/app_localizations.dart';
import 'seat_painter.dart';

class TicketScreen extends ConsumerStatefulWidget {
  const TicketScreen({super.key, required this.ticket, required this.show});

  final Ticket ticket;
  final WalletShow? show;

  @override
  ConsumerState<TicketScreen> createState() => _TicketScreenState();
}

class _TicketScreenState extends ConsumerState<TicketScreen> {
  late final ScreenLight _light;

  @override
  void initState() {
    super.initState();
    _light = ref.read(screenLightProvider);
    unawaited(_light.full());
  }

  @override
  void dispose() {
    unawaited(_light.restore());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final theme = Theme.of(context).textTheme;
    final ticket = widget.ticket;
    final show = widget.show;
    final place = SeatPlace.parse(ticket.label);
    final seat = l.seatBig(place.section, place.row, '${place.number}');
    return Scaffold(
      appBar: AppBar(title: Text(l.ticketsHeading)),
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, box) => SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Black on white in both themes: scanners expect it.
                Center(
                  child: Semantics(
                    label: l.qrFor(seat),
                    image: true,
                    child: QrImageView(
                      data: ticket.qr,
                      size: min(box.maxWidth - 40, 320),
                      padding: const EdgeInsets.all(20),
                      backgroundColor: Colors.white,
                      eyeStyle: const QrEyeStyle(
                        eyeShape: QrEyeShape.square,
                        color: Colors.black,
                      ),
                      dataModuleStyle: const QrDataModuleStyle(
                        dataModuleShape: QrDataModuleShape.square,
                        color: Colors.black,
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 20),
                Text(seat, style: theme.titleLarge),
                Text(l.showAt(ticket.door), style: theme.titleMedium),
                if (show != null) ...[
                  const SizedBox(height: 12),
                  Text(show.title),
                  Text(
                    l.showMeta(
                      show.venueName,
                      showDate(l.localeName, show.startsAt),
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                Text(l.signed, style: theme.bodySmall),
                Text(l.ticketId(ticket.id), style: theme.bodySmall),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
