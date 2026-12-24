import 'package:flutter/material.dart';

import '../l10n/app_localizations.dart';
import '../screens/show_screen.dart';
import 'theme.dart';

class FanApp extends StatelessWidget {
  const FanApp({super.key, this.locale});

  /// Null follows the phone.
  final Locale? locale;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      onGenerateTitle: (context) => AppLocalizations.of(context).appTitle,
      locale: locale,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      supportedLocales: AppLocalizations.supportedLocales,
      theme: fanTheme(Brightness.light),
      darkTheme: fanTheme(Brightness.dark),
      home: const ShowScreen(showId: 'demo'),
    );
  }
}
