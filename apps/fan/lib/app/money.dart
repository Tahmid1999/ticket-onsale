import 'package:intl/intl.dart';

String euros(String locale, int cents) => NumberFormat.simpleCurrency(
  locale: locale,
  name: 'EUR',
).format(cents / 100);
