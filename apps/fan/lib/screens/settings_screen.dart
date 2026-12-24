import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/providers.dart';
import '../l10n/app_localizations.dart';
import 'my_data_section.dart';

class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final language = ref.watch(languageProvider);
    // Each language under its own name, whatever the app is set to.
    final choices = <String, String>{
      '': l.systemLanguage,
      'en': 'English',
      'de': 'Deutsch',
    };
    return Scaffold(
      appBar: AppBar(title: Text(l.settings)),
      body: SafeArea(
        child: ListView(
          children: [
            ListTile(
              title: Text(
                l.language,
                style: Theme.of(context).textTheme.titleSmall,
              ),
            ),
            ValueListenableBuilder(
              valueListenable: language,
              builder: (context, locale, _) => RadioGroup<String>(
                groupValue: locale?.languageCode ?? '',
                onChanged: (code) => language.choose(
                  code == null || code.isEmpty ? null : Locale(code),
                ),
                child: Column(
                  children: [
                    for (final MapEntry(:key, :value) in choices.entries)
                      RadioListTile(value: key, title: Text(value)),
                  ],
                ),
              ),
            ),
            const Divider(),
            const MyDataSection(),
            const Divider(),
            ListTile(
              title: Text(l.licences),
              onTap: () => showLicensePage(
                context: context,
                applicationName: l.appTitle,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
