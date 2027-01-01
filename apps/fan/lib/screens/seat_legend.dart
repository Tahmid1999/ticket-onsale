import 'package:flutter/material.dart';

import '../core/seat_map.dart';
import '../l10n/app_localizations.dart';
import 'seat_painter.dart';

String stateName(AppLocalizations l, SeatLook look) => switch (look) {
  SeatLook.free => l.stateFree,
  SeatLook.picked => l.statePicked,
  SeatLook.held => l.stateHeld,
  SeatLook.yours => l.stateYours,
  SeatLook.paying => l.statePaying,
  SeatLook.sold => l.stateSold,
};

class SeatMark extends StatelessWidget {
  const SeatMark(this.look, {super.key, this.size = 16});

  final SeatLook look;
  final double size;

  @override
  Widget build(BuildContext context) => CustomPaint(
    size: Size.square(size),
    painter: _MarkPainter(look, Theme.of(context).colorScheme),
  );
}

class _MarkPainter extends CustomPainter {
  const _MarkPainter(this.look, this.scheme);

  final SeatLook look;
  final ColorScheme scheme;

  @override
  void paint(Canvas canvas, Size size) =>
      paintMark(canvas, Offset.zero & size, look, scheme);

  @override
  bool shouldRepaint(_MarkPainter old) =>
      look != old.look || scheme != old.scheme;
}

class SeatLegend extends StatelessWidget {
  const SeatLegend({super.key});

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Wrap(
      spacing: 16,
      runSpacing: 8,
      children: [
        for (final look in SeatLook.values)
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              SeatMark(look),
              const SizedBox(width: 6),
              Flexible(child: Text(stateName(l, look))),
            ],
          ),
      ],
    );
  }
}
