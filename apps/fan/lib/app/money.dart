import 'package:intl/intl.dart';

const _vatBasisPoints = 700;

String euros(String locale, int cents) => NumberFormat.simpleCurrency(
  locale: locale,
  name: 'EUR',
).format(cents / 100);

/// Prices include VAT. It is rounded seat by seat, as the website and the invoice do.
int vatCents(Iterable<int> prices) => prices.fold(
  0,
  (sum, cents) =>
      sum + (cents * _vatBasisPoints / (10000 + _vatBasisPoints)).round(),
);
