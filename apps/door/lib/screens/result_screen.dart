import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../app/theme.dart';
import '../core/door_store.dart';
import '../core/gate.dart';

class ResultScreen extends StatefulWidget {
  const ResultScreen({
    super.key,
    required this.verdict,
    required this.onAnswer,
    required this.onClose,
  });

  final Verdict verdict;
  final void Function({required bool letIn}) onAnswer;
  final VoidCallback onClose;

  @override
  State<ResultScreen> createState() => _ResultScreenState();
}

class _ResultScreenState extends State<ResultScreen> {
  Timer? _close;

  bool get _asks => widget.verdict.result == ScanResult.wrongDoor;

  @override
  void initState() {
    super.initState();
    if (widget.verdict.result == ScanResult.admitted) {
      unawaited(HapticFeedback.mediumImpact());
    } else {
      unawaited(HapticFeedback.vibrate());
    }
    if (!_asks) {
      _close = Timer(const Duration(milliseconds: 1500), widget.onClose);
    }
  }

  @override
  void dispose() {
    _close?.cancel();
    super.dispose();
  }

  String get _detail {
    final Verdict(:result, :ticket, :earlier) = widget.verdict;
    return switch (result) {
      ScanResult.admitted => '${ticket!.seatText} · first scan',
      ScanResult.wrongDoor => 'Door ${ticket!.door} · let in?',
      ScanResult.duplicate =>
        'Already scanned ${_clock(earlier!.at)} at Door ${earlier.door}',
      ScanResult.revoked => 'Refunded',
      ScanResult.otherShow => 'Ticket for another show',
      ScanResult.forged => 'Not a valid ticket',
    };
  }

  static String _clock(DateTime at) =>
      at.toLocal().toIso8601String().substring(11, 19);

  @override
  Widget build(BuildContext context) {
    final (color, ink, icon, word) = switch (widget.verdict.result) {
      ScanResult.admitted => (
        admitColor,
        Colors.white,
        Icons.check_circle,
        'Admit',
      ),
      ScanResult.wrongDoor => (checkColor, Colors.black, Icons.help, 'Check'),
      _ => (refuseColor, Colors.white, Icons.cancel, 'Refuse'),
    };
    final text = Theme.of(context).textTheme;
    return Material(
      color: color,
      child: InkWell(
        onTap: _asks ? null : widget.onClose,
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: Column(
                children: [
                  Semantics(
                    liveRegion: true,
                    child: Column(
                      children: [
                        Icon(icon, size: 112, color: ink),
                        Text(
                          word,
                          style: text.displayMedium?.copyWith(color: ink),
                        ),
                        const SizedBox(height: 16),
                        Text(
                          _detail,
                          textAlign: TextAlign.center,
                          style: text.headlineSmall?.copyWith(color: ink),
                        ),
                      ],
                    ),
                  ),
                  if (_asks) ...[
                    const SizedBox(height: 32),
                    _Answer('Let in', () => widget.onAnswer(letIn: true)),
                    const SizedBox(height: 16),
                    _Answer('Turn away', () => widget.onAnswer(letIn: false)),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Answer extends StatelessWidget {
  const _Answer(this.label, this.onPressed);

  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: double.infinity,
      child: FilledButton(
        style: FilledButton.styleFrom(
          backgroundColor: Colors.black,
          foregroundColor: Colors.white,
        ),
        onPressed: onPressed,
        child: Text(label),
      ),
    );
  }
}
