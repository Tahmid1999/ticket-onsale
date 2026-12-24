import 'package:flutter/material.dart';

import '../data/http_door_api.dart';

class DoorChoice extends StatelessWidget {
  const DoorChoice({
    super.key,
    required this.show,
    required this.onDoor,
    required this.onBack,
  });

  final FoundShow show;
  final void Function(int door)? onDoor;
  final VoidCallback onBack;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final localizations = MaterialLocalizations.of(context);
    final starts = show.startsAt.toLocal();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(show.title, style: text.headlineMedium),
        Text(show.workspace, style: text.titleMedium),
        Text(
          '${localizations.formatMediumDate(starts)}, '
          '${localizations.formatTimeOfDay(TimeOfDay.fromDateTime(starts))}',
        ),
        const SizedBox(height: 24),
        Text('Which door are you at?', style: text.titleLarge),
        for (final door in show.doors)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: FilledButton(
              onPressed: onDoor == null ? null : () => onDoor!(door),
              child: Text('Door $door'),
            ),
          ),
        const SizedBox(height: 12),
        TextButton(onPressed: onBack, child: const Text('Use another code')),
      ],
    );
  }
}
