import 'package:flutter/material.dart';

class RevokedScreen extends StatelessWidget {
  const RevokedScreen({super.key, required this.unsent, required this.onJoin});

  final int unsent;
  final VoidCallback onJoin;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(
              children: [
                const Icon(Icons.block, size: 96),
                const SizedBox(height: 16),
                Text(
                  'This phone was removed from the door',
                  textAlign: TextAlign.center,
                  style: text.headlineSmall,
                ),
                if (unsent > 0)
                  Padding(
                    padding: const EdgeInsets.only(top: 16),
                    child: Text(
                      'Scans not sent: $unsent. They are kept on this phone.',
                      textAlign: TextAlign.center,
                      style: text.titleMedium,
                    ),
                  ),
                const SizedBox(height: 32),
                FilledButton(
                  onPressed: onJoin,
                  child: const Text('Join again'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
