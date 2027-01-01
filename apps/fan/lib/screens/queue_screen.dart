import 'package:flutter/material.dart';

import '../app/dates.dart';
import '../app/routes.dart';
import '../app/show_session.dart';
import '../core/models.dart';
import '../core/queue.dart';
import '../l10n/app_localizations.dart';

class QueueScreen extends StatefulWidget {
  const QueueScreen({super.key, required this.session, required this.show});

  final ShowSession session;
  final Show show;

  @override
  State<QueueScreen> createState() => _QueueScreenState();
}

class _QueueScreenState extends State<QueueScreen> {
  bool _left = false;
  // The place last read out, and what was said about it.
  int? _spokenAhead;
  String _spoken = '';

  @override
  void initState() {
    super.initState();
    widget.session.addListener(_follow);
    widget.session.joinQueue();
    WidgetsBinding.instance.addPostFrameCallback((_) => _follow());
  }

  @override
  void dispose() {
    widget.session.removeListener(_follow);
    super.dispose();
  }

  void _follow() {
    if (!mounted) return;
    if (!_left && widget.session.pass != null) {
      _left = true;
      openSeats(context, widget.session, widget.show, replace: true);
    } else {
      setState(() {});
    }
  }

  String _line(AppLocalizations l, QueueWaiting place) {
    final presale = widget.show.onSaleAt.isAfter(
      widget.session.queue.clock.now(),
    );
    if (presale) return l.queueLinePresale(place.ahead);
    if (place.ahead == 0) return l.front;
    final eta = place.etaSec < 60
        ? l.etaSoon
        : l.etaMin((place.etaSec / 60).round());
    return l.queueLine(place.ahead, eta);
  }

  // Every poll would talk over the screen reader, so only a real move is read out.
  String _announce(int ahead, String line) {
    final last = _spokenAhead;
    if (last == null || ahead <= last * 3 ~/ 4 || (ahead == 0 && last > 0)) {
      _spokenAhead = ahead;
      _spoken = line;
    }
    return _spoken;
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(l.queueHeading)),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: switch (widget.session.queue.state) {
            QueueJoining() => [Text(l.joining)],
            final QueueWaiting place => _waiting(l, place),
            QueueAdmitted() => [Text(l.admitted)],
            QueueDropped() => _again(l, l.dropped),
            QueuePassExpired() => _again(l, l.passExpired),
            QueueEnded() => [Text(l.showEnded)],
          },
        ),
      ),
    );
  }

  List<Widget> _waiting(AppLocalizations l, QueueWaiting place) {
    final theme = Theme.of(context).textTheme;
    final line = _line(l, place);
    final opens = widget.show.onSaleAt;
    return [
      Semantics(
        key: const Key('queue-announcement'),
        liveRegion: true,
        label: _announce(place.ahead, line),
        child: ExcludeSemantics(
          child: Column(
            children: [
              Text('${place.ahead}', style: theme.displayLarge),
              Text(l.ahead),
              const SizedBox(height: 16),
              Text(line, textAlign: TextAlign.center),
            ],
          ),
        ),
      ),
      if (opens.isAfter(widget.session.queue.clock.now())) ...[
        const SizedBox(height: 16),
        Text(l.presale(showDate(l.localeName, opens))),
      ],
      const SizedBox(height: 24),
      Text(l.keepOpen, style: theme.bodySmall),
    ];
  }

  List<Widget> _again(AppLocalizations l, String why) => [
    Semantics(liveRegion: true, child: Text(why)),
    const SizedBox(height: 16),
    FilledButton(
      onPressed: () {
        _spokenAhead = null;
        widget.session.rejoinQueue();
      },
      child: Text(l.rejoin),
    ),
  ];
}
