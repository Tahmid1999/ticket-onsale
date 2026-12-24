import '../app/show_session.dart';
import '../l10n/app_localizations.dart';
import 'seat_legend.dart';
import 'seat_painter.dart';

String noticeText(AppLocalizations l, Notice notice) {
  final names = [
    for (final label in notice.seats) _seatName(l, SeatPlace.parse(label)),
  ].join('; ');
  return switch (notice.kind) {
    NoticeKind.limit => l.limit,
    NoticeKind.unavailable => l.unavailable(names, stateName(l, notice.look!)),
    NoticeKind.lost => l.lost(names),
    NoticeKind.hasHold => l.hasHold,
    NoticeKind.taken => l.taken(notice.seats.length, names),
    NoticeKind.activeHold => l.activeHold,
    NoticeKind.network => l.network,
    NoticeKind.released => l.seatsReleased,
    NoticeKind.expired => l.holdExpired,
    NoticeKind.passExpired => l.passExpired,
  };
}

String _seatName(AppLocalizations l, SeatPlace place) =>
    l.seatShort(place.section, place.row, '${place.number}');
