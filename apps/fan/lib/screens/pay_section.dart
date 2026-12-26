import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/providers.dart';
import '../app/show_session.dart';
import '../core/models.dart';
import '../l10n/app_localizations.dart';

/// The way to pay, once the seats are in payment.
class PaySection extends ConsumerWidget {
  const PaySection({
    super.key,
    required this.session,
    required this.payment,
    required this.total,
  });

  final ShowSession session;
  final Payment payment;
  final String total;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final theme = Theme.of(context).textTheme;
    final card = ref.watch(cardSheetProvider);
    final stub = payment.provider == 'stub';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(
          header: true,
          child: Text(l.payHeading, style: theme.titleMedium),
        ),
        const SizedBox(height: 8),
        if (stub) ...[
          Text(l.stubNote),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: session.busy
                ? null
                : () => session.payWithStub(payment.clientSecret),
            child: Text(l.stubButton),
          ),
        ] else if (card.ready) ...[
          Text(l.cardHint),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: session.busy ? null : () => session.payByCard(card),
            child: Text(l.cardButton(total)),
          ),
        ] else
          Text(l.noKey),
      ],
    );
  }
}
