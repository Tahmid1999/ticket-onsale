import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/providers.dart';
import '../core/api_error.dart';
import '../l10n/app_localizations.dart';

enum _Outcome { saved, deleted, nothing, paying, failed }

/// Lets a guest take their data with them or have it removed.
class MyDataSection extends ConsumerStatefulWidget {
  const MyDataSection({super.key});

  @override
  ConsumerState<MyDataSection> createState() => _MyDataSectionState();
}

class _MyDataSectionState extends ConsumerState<MyDataSection> {
  bool _busy = false;
  _Outcome? _outcome;

  Future<void> _run(Future<_Outcome?> Function() step) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _outcome = null;
    });
    _Outcome? outcome;
    try {
      outcome = await step();
    } on ApiError catch (e) {
      outcome = switch (e.status) {
        401 => _Outcome.nothing,
        409 => _Outcome.paying,
        _ => _Outcome.failed,
      };
    } on Exception {
      outcome = _Outcome.failed;
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _outcome = outcome;
        });
      }
    }
  }

  Future<_Outcome?> _download() async {
    final sharing = ref.read(exportShareProvider);
    final text = await ref.read(apiProvider).exportMe();
    final folder = await sharing.folder();
    final file = File('${folder.path}/my-ticket-data.json')
      ..writeAsStringSync(text);
    try {
      return await sharing.share(file) ? _Outcome.saved : null;
    } finally {
      file.deleteSync();
    }
  }

  Future<_Outcome?> _delete() async {
    // Read up front: the fan may leave this screen while the server answers.
    final api = ref.read(apiProvider);
    final wallet = ref.read(walletProvider);
    final gone = ref.read(guestGoneProvider.notifier);
    if (!await _confirmed()) return null;
    Future<void> drop() {
      gone.state++;
      return wallet.clear();
    }

    try {
      await api.deleteMe();
    } on ApiError catch (e) {
      if (e.status == 401) await drop();
      rethrow;
    }
    await drop();
    return _Outcome.deleted;
  }

  Future<bool> _confirmed() async {
    final l = AppLocalizations.of(context);
    final yes = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        scrollable: true,
        title: Text(l.dataAsk),
        content: Text(l.dataWarning),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(l.dataKeep),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(l.dataYes),
          ),
        ],
      ),
    );
    return yes ?? false;
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final status = switch (_outcome) {
      _Outcome.saved => l.dataSaved,
      _Outcome.deleted => l.dataDeleted,
      _Outcome.nothing => l.dataNothing,
      _Outcome.paying => l.dataPaying,
      _Outcome.failed => l.dataFailed,
      null => '',
    };
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l.dataTitle, style: Theme.of(context).textTheme.titleSmall),
          const SizedBox(height: 12),
          OutlinedButton(
            onPressed: _busy ? null : () => _run(_download),
            child: Text(l.dataDownload),
          ),
          const SizedBox(height: 8),
          OutlinedButton(
            onPressed: _busy ? null : () => _run(_delete),
            child: Text(l.dataDelete),
          ),
          Semantics(liveRegion: true, child: Text(status)),
        ],
      ),
    );
  }
}
