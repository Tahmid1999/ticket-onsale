import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../screens/join_screen.dart';
import '../screens/scan_screen.dart';
import 'providers.dart';
import 'theme.dart';

class DoorApp extends ConsumerWidget {
  const DoorApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return MaterialApp(
      title: 'Ticket door',
      theme: doorTheme(),
      home: ref
          .watch(doorProvider)
          .when(
            data: (session) => session == null
                ? const JoinScreen()
                : ScanScreen(session: session),
            loading: () => const Scaffold(
              body: Center(child: CircularProgressIndicator()),
            ),
            error: (error, _) => const Scaffold(
              body: Center(
                child: Text('Could not open the saved scans. Restart the app.'),
              ),
            ),
          ),
    );
  }
}
