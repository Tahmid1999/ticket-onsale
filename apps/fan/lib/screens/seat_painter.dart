import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../core/seat_map.dart';

const sections = [
  (id: 'L', seats: 15),
  (id: 'C', seats: 20),
  (id: 'R', seats: 15),
];
const rowLetters = 'ABCDEFGHIJ';

/// Where a seat is. The label counts rows from 1: C-4-07 is section C, row D, seat 7.
class SeatPlace {
  SeatPlace.parse(String label) : this._(label.split('-'));

  SeatPlace._(List<String> parts)
    : section = parts[0],
      rowIndex = int.parse(parts[1]) - 1,
      number = int.parse(parts[2]);

  final String section;
  final int rowIndex;
  final int number;

  String get row => rowLetters[rowIndex];
}

/// The hall in its own units: rows front to back, three blocks side by side.
abstract final class Hall {
  static const pitch = 20.0;
  static const seat = 16.0;
  static const margin = 24.0;
  static const aisle = 20.0;
  static const top = 56.0;
  static const size = Size(
    margin * 2 + 50 * pitch + 2 * aisle,
    top + 10 * pitch + 8,
  );

  static double blockStart(String section) {
    var x = margin;
    for (final s in sections) {
      if (s.id == section) break;
      x += s.seats * pitch + aisle;
    }
    return x;
  }

  static double blockWidth(String section) =>
      sections.firstWhere((s) => s.id == section).seats * pitch;

  static Offset centreOf(SeatPlace place) => Offset(
    blockStart(place.section) + (place.number - 0.5) * pitch,
    top + (place.rowIndex + 0.5) * pitch,
  );
}

/// Each state has its own shape, so none depends on colour.
void paintMark(Canvas canvas, Rect r, SeatLook look, ColorScheme scheme) {
  final fill = Paint();
  final line = Paint()
    ..style = PaintingStyle.stroke
    ..strokeWidth = r.width / 8;
  final c = r.center;
  final u = r.width / 2;
  Path diamond() => Path()
    ..moveTo(c.dx, r.top)
    ..lineTo(r.right, c.dy)
    ..lineTo(c.dx, r.bottom)
    ..lineTo(r.left, c.dy)
    ..close();

  switch (look) {
    case SeatLook.free:
      canvas.drawCircle(c, u * 0.8, line..color = scheme.primary);
    case SeatLook.picked:
      canvas.drawCircle(c, u, fill..color = scheme.primary);
      canvas.drawPath(
        Path()
          ..moveTo(c.dx - u * 0.5, c.dy)
          ..lineTo(c.dx - u * 0.1, c.dy + u * 0.4)
          ..lineTo(c.dx + u * 0.5, c.dy - u * 0.35),
        line..color = scheme.onPrimary,
      );
    case SeatLook.held:
      canvas.drawRect(r.deflate(u * 0.15), fill..color = scheme.outline);
      canvas.drawLine(
        c.translate(-u * 0.5, 0),
        c.translate(u * 0.5, 0),
        line..color = scheme.surface,
      );
    case SeatLook.sold:
      final box = r.deflate(u * 0.3);
      line.color = scheme.outline;
      canvas.drawLine(box.topLeft, box.bottomRight, line);
      canvas.drawLine(box.topRight, box.bottomLeft, line);
    case SeatLook.yours:
      canvas.drawPath(diamond(), fill..color = scheme.tertiary);
    case SeatLook.paying:
      canvas.drawPath(diamond(), line..color = scheme.tertiary);
      canvas.drawCircle(c, u * 0.25, fill..color = scheme.tertiary);
  }
}

class HallPainter extends CustomPainter {
  HallPainter({
    required this.places,
    required this.looks,
    required this.scheme,
    required this.stage,
  });

  final List<SeatPlace> places;
  final List<SeatLook> looks;
  final ColorScheme scheme;
  final String stage;

  @override
  void paint(Canvas canvas, Size size) {
    void write(String text, Offset centre) {
      final painter = TextPainter(
        text: TextSpan(
          text: text,
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontSize: 13,
            fontFamily: 'Roboto',
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      painter.paint(canvas, centre - painter.size.center(Offset.zero));
    }

    canvas.drawRect(
      Rect.fromLTWH(size.width * 0.2, 2, size.width * 0.6, 22),
      Paint()..color = scheme.surfaceContainerHighest,
    );
    write(stage, Offset(size.width / 2, 13));
    for (final s in sections) {
      write(
        s.id,
        Offset(Hall.blockStart(s.id) + Hall.blockWidth(s.id) / 2, 40),
      );
    }
    for (var row = 0; row < rowLetters.length; row++) {
      final y = Hall.top + (row + 0.5) * Hall.pitch;
      write(rowLetters[row], Offset(Hall.margin / 2, y));
      write(rowLetters[row], Offset(size.width - Hall.margin / 2, y));
    }
    for (var i = 0; i < places.length; i++) {
      final rect = Rect.fromCircle(
        center: Hall.centreOf(places[i]),
        radius: Hall.seat / 2,
      );
      paintMark(canvas, rect, looks[i], scheme);
    }
  }

  @override
  bool shouldRepaint(HallPainter old) =>
      !listEquals(looks, old.looks) ||
      places.length != old.places.length ||
      scheme != old.scheme ||
      stage != old.stage;
}
