import 'package:intl/intl.dart';

/// The wall clock in Europe/Berlin, where the venues are and which the website shows.
/// The phone may be anywhere. EU summer time runs from the last Sunday of March to the
/// last Sunday of October, switching at 01:00 UTC.
DateTime venueTime(DateTime instant) {
  final utc = instant.toUtc();
  // Both months have 31 days.
  DateTime lastSunday(int month) {
    final end = DateTime.utc(utc.year, month, 31, 1);
    return end.subtract(Duration(days: end.weekday % 7));
  }

  final summer = !utc.isBefore(lastSunday(3)) && utc.isBefore(lastSunday(10));
  return utc.add(Duration(hours: summer ? 2 : 1));
}

String showDate(String locale, DateTime instant) =>
    DateFormat.yMMMMEEEEd(locale).add_jm().format(venueTime(instant));
