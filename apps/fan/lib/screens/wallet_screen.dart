import 'package:flutter/material.dart';

import '../l10n/app_localizations.dart';

/// Placeholder until the wallet is built.
class WalletScreen extends StatelessWidget {
  const WalletScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(AppLocalizations.of(context).ticketsHeading)),
  );
}
