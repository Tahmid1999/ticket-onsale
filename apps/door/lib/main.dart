import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hive_ce_flutter/hive_flutter.dart';

import 'app/app.dart';
import 'app/providers.dart';
import 'data/session_store.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Hive.initFlutter();
  final sessions = await HiveSessionStore.open();
  runApp(
    ProviderScope(
      overrides: [sessionStoreProvider.overrideWithValue(sessions)],
      child: const DoorApp(),
    ),
  );
}
