import 'package:flutter/services.dart';
import 'package:flutter_stripe/flutter_stripe.dart';

/// The bank or Stripe said no. [reason] is the sheet's own message, when it has one.
class CardRefused implements Exception {
  const CardRefused([this.reason]);

  final String? reason;
}

abstract interface class CardSheet {
  /// False in a build without a publishable key.
  bool get ready;

  /// True when the card went through, false when the fan closed the sheet.
  Future<bool> pay(String clientSecret);
}

class StripeCardSheet implements CardSheet {
  const StripeCardSheet(this.publishableKey);

  final String publishableKey;

  // Test mode only, as on the website: no real card is ever charged.
  @override
  bool get ready => publishableKey.startsWith('pk_test_');

  @override
  Future<bool> pay(String clientSecret) async {
    try {
      Stripe.publishableKey = publishableKey;
      await Stripe.instance.applySettings();
      await Stripe.instance.initPaymentSheet(
        paymentSheetParameters: SetupPaymentSheetParameters(
          paymentIntentClientSecret: clientSecret,
          merchantDisplayName: 'Ticket on-sale',
        ),
      );
      await Stripe.instance.presentPaymentSheet();
      return true;
    } on StripeException catch (e) {
      if (e.error.code == FailureCode.Canceled) return false;
      throw CardRefused(e.error.localizedMessage);
    } on PlatformException catch (e) {
      throw CardRefused(e.message);
    }
  }
}
