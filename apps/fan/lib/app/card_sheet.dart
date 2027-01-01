import 'package:flutter/services.dart';
import 'package:flutter_stripe/flutter_stripe.dart';

/// The bank or Stripe said no. [reason] is the sheet's own message, when it has one.
class CardRefused implements Exception {
  const CardRefused([this.reason]);

  final String? reason;
}

/// Stripe never answered, so nobody refused the card.
class CardUnreachable implements Exception {
  const CardUnreachable();
}

Exception cardFailure(LocalizedErrorMessage error) {
  // The plugin gives a lost connection no code of its own. Only its raw message, which
  // names the address it could not reach, sets it apart from a failed bank check.
  if (error.message?.contains('api.stripe.com') ?? false) {
    return const CardUnreachable();
  }
  return CardRefused(error.localizedMessage);
}

abstract interface class CardSheet {
  /// False in a build without a publishable key.
  bool get ready;

  /// True when the card went through, false when the sheet closed without a payment: by
  /// the fan, or by itself after [closesIn].
  Future<bool> pay(String clientSecret, {required Duration closesIn});
}

class StripeCardSheet implements CardSheet {
  const StripeCardSheet(this.publishableKey);

  final String publishableKey;

  // Test mode only, as on the website: no real card is ever charged.
  @override
  bool get ready => publishableKey.startsWith('pk_test_');

  @override
  Future<bool> pay(String clientSecret, {required Duration closesIn}) async {
    try {
      Stripe.publishableKey = publishableKey;
      await Stripe.instance.applySettings();
      await Stripe.instance.initPaymentSheet(
        paymentSheetParameters: SetupPaymentSheetParameters(
          paymentIntentClientSecret: clientSecret,
          merchantDisplayName: 'Ticket on-sale',
        ),
      );
      await Stripe.instance.presentPaymentSheet(
        options: PaymentSheetPresentOptions(timeout: closesIn.inMilliseconds),
      );
      return true;
    } on StripeException catch (e) {
      final error = e.error;
      if (error.code == FailureCode.Canceled ||
          error.code == FailureCode.Timeout) {
        return false;
      }
      throw cardFailure(error);
    } on PlatformException catch (e) {
      throw CardRefused(e.message);
    }
  }
}
