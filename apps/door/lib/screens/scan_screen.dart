import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/door_session.dart';
import '../app/providers.dart';
import '../core/sync.dart';
import 'paste_sheet.dart';
import 'result_screen.dart';
import 'revoked_screen.dart';
import 'status_bar.dart';

class ScanScreen extends ConsumerWidget {
  const ScanScreen({super.key, required this.session});

  final DoorSession session;

  Future<void> _leave(BuildContext context, WidgetRef ref) async {
    final unsent = session.pending;
    final sure = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        scrollable: true,
        title: const Text('Leave this door?'),
        content: Text(switch (unsent) {
          0 => 'You need a door code to join again.',
          1 =>
            '1 scan has not been sent. It stays on this phone and will not '
                'reach the organiser.',
          _ =>
            '$unsent scans have not been sent. They stay on this phone and '
                'will not reach the organiser.',
        }),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Stay'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Leave'),
          ),
        ],
      ),
    );
    if (sure == true) await ref.read(doorProvider.notifier).leave();
  }

  Future<void> _paste(BuildContext context) async {
    final text = await askForTicket(context);
    if (text != null) await session.scan(text);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final camera = ref.watch(cameraProvider);
    return ListenableBuilder(
      listenable: session,
      builder: (context, _) {
        if (session.status == SyncStatus.revoked) {
          return RevokedScreen(
            unsent: session.pending,
            onJoin: ref.read(doorProvider.notifier).leave,
          );
        }
        final verdict = session.verdict;
        // Back must not skip past a question that is waiting for an answer.
        return PopScope(
          canPop: verdict == null,
          child: Stack(
            children: [
              Scaffold(
                appBar: AppBar(
                  title: Text('Door ${session.manifest.door}'),
                  actions: [
                    IconButton(
                      tooltip: 'Leave this door',
                      onPressed: () => _leave(context, ref),
                      icon: const Icon(Icons.logout),
                    ),
                  ],
                ),
                body: SafeArea(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      StatusBar(session: session),
                      Expanded(
                        child: camera((code) => unawaited(session.scan(code))),
                      ),
                      Padding(
                        padding: const EdgeInsets.all(12),
                        child: SizedBox(
                          width: double.infinity,
                          child: OutlinedButton(
                            onPressed: () => _paste(context),
                            child: const Text(
                              'Type or paste a ticket',
                              textAlign: TextAlign.center,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              if (verdict != null)
                Positioned.fill(
                  child: ResultScreen(
                    key: ObjectKey(verdict),
                    verdict: verdict,
                    onAnswer: ({required letIn}) =>
                        unawaited(session.answer(letIn: letIn)),
                    onClose: session.dismiss,
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}
