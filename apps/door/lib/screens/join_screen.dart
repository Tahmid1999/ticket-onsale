import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/providers.dart';
import '../core/door_api.dart';
import '../data/http_door_api.dart';
import 'door_choice.dart';

class JoinScreen extends ConsumerStatefulWidget {
  const JoinScreen({super.key});

  @override
  ConsumerState<JoinScreen> createState() => _JoinScreenState();
}

class _JoinScreenState extends ConsumerState<JoinScreen> {
  final _code = TextEditingController();
  FoundShow? _show;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _attempt(Future<void> Function() task) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    String? error;
    try {
      await task();
    } on BadCode {
      error = 'That code does not work. Check it or ask for a new one.';
    } on SlowDown {
      error = 'Too many tries. Wait ten minutes and try again.';
    } on DoorOffline {
      error = 'No network. Check the connection and try again.';
    } on DeviceRevoked {
      error = 'This phone was removed. Ask for a new code.';
    }
    // A successful join replaces this screen.
    if (!mounted) return;
    setState(() {
      _busy = false;
      _error = error;
    });
  }

  Future<void> _find() async {
    final code = _code.text;
    if (code.length != 8) return;
    await _attempt(() async {
      final show = await ref.read(apiProvider)(null).lookup(code);
      if (mounted) setState(() => _show = show);
    });
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final show = _show;
    return Scaffold(
      appBar: AppBar(title: const Text('Ticket door')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            if (show == null) ...[
              TextField(
                controller: _code,
                autocorrect: false,
                textCapitalization: TextCapitalization.characters,
                style: theme.textTheme.headlineMedium,
                inputFormatters: [
                  TextInputFormatter.withFunction(
                    (_, value) =>
                        value.copyWith(text: value.text.toUpperCase()),
                  ),
                  LengthLimitingTextInputFormatter(8),
                ],
                decoration: const InputDecoration(
                  labelText: 'Door code',
                  border: OutlineInputBorder(),
                ),
                onSubmitted: (_) => _find(),
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: _busy ? null : _find,
                child: const Text('Find show'),
              ),
            ] else
              DoorChoice(
                show: show,
                onDoor: _busy
                    ? null
                    : (door) => _attempt(
                        () => ref
                            .read(doorProvider.notifier)
                            .join(_code.text, door),
                      ),
                onBack: () => setState(() => _show = null),
              ),
            if (_error case final error?)
              Padding(
                padding: const EdgeInsets.only(top: 16),
                child: Semantics(
                  liveRegion: true,
                  child: Text(
                    error,
                    style: theme.textTheme.titleMedium?.copyWith(
                      color: theme.colorScheme.error,
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
