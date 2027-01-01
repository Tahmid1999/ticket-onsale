import 'package:fan/app/card_sheet.dart';
import 'package:flutter_stripe/flutter_stripe.dart';
import 'package:flutter_test/flutter_test.dart';

LocalizedErrorMessage failure(String message, {String? type}) =>
    LocalizedErrorMessage(
      code: FailureCode.Failed,
      message: message,
      localizedMessage: message,
      type: type,
    );

void main() {
  test('a raw request error means Stripe was not reached', () {
    final e = cardFailure(
      failure('Failed to execute GET https://api.stripe.com/v1/elements'),
    );
    expect(e, isA<CardUnreachable>());
  });

  test('a failed bank check carries no type but is still a refusal', () {
    final e = cardFailure(failure('We could not authenticate your card.'));
    expect(e, isA<CardRefused>());
    expect((e as CardRefused).reason, 'We could not authenticate your card.');
  });

  test('a declined card keeps the reason from Stripe', () {
    final e = cardFailure(failure('Card declined.', type: 'card_error'));
    expect((e as CardRefused).reason, 'Card declined.');
  });
}
