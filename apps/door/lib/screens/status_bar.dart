import 'package:flutter/material.dart';

import '../app/door_session.dart';
import '../core/sync.dart';

class StatusBar extends StatelessWidget {
  const StatusBar({super.key, required this.session});

  final DoorSession session;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final online = session.status == SyncStatus.online;
    return Material(
      color: theme.colorScheme.surfaceContainerHighest,
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: DefaultTextStyle.merge(
          style: theme.textTheme.titleMedium,
          child: Wrap(
            spacing: 16,
            runSpacing: 4,
            children: [
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(online ? Icons.cloud_done : Icons.cloud_off, size: 20),
                  const SizedBox(width: 6),
                  Text(online ? 'online' : 'offline'),
                ],
              ),
              Text('${session.pending} waiting to send'),
              Text('${session.admitted} admitted here'),
            ],
          ),
        ),
      ),
    );
  }
}
