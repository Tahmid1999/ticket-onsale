import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../l10n/app_localizations.dart';
import '../screens/show_screen.dart';
import 'providers.dart';
import 'theme.dart';

class FanApp extends ConsumerWidget {
  const FanApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final language = ref.watch(languageProvider);
    return ValueListenableBuilder(
      valueListenable: language,
      builder: (context, locale, _) => MaterialApp(
        onGenerateTitle: (context) => AppLocalizations.of(context).appTitle,
        locale: locale,
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        theme: fanTheme(Brightness.light),
        darkTheme: fanTheme(Brightness.dark),
        home: const ShowScreen(showId: 'demo'),
      ),
    );
  }
}
