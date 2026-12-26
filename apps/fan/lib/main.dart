import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hive_ce_flutter/hive_ce_flutter.dart';

import 'app/app.dart';
import 'app/language.dart';
import 'app/providers.dart';
import 'core/wallet.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Hive.initFlutter();
  final tickets = await Hive.openBox<String>('wallet');
  final settings = await Hive.openBox<String>('settings');
  runApp(
    ProviderScope(
      overrides: [
        walletProvider.overrideWithValue(Wallet(tickets)),
        languageProvider.overrideWithValue(LanguageChoice(settings)),
      ],
      child: const FanApp(),
    ),
  );
}
