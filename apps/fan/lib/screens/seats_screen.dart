import 'dart:math';

import 'package:flutter/material.dart';

import '../app/money.dart';
import '../app/routes.dart';
import '../app/show_session.dart';
import '../core/models.dart';
import '../core/queue.dart';
import '../l10n/app_localizations.dart';
import 'notice.dart';
import 'seat_legend.dart';
import 'seat_list.dart';
import 'seat_painter.dart';

class SeatsScreen extends StatefulWidget {
  const SeatsScreen({super.key, required this.session, required this.show});

  final ShowSession session;
  final Show show;

  @override
  State<SeatsScreen> createState() => _SeatsScreenState();
}

class _SeatsScreenState extends State<SeatsScreen> {
  final _view = TransformationController();
  Size? _viewport;

  ShowSession get _session => widget.session;

  @override
  void initState() {
    super.initState();
    _session.openSeats();
  }

  @override
  void dispose() {
    _view.dispose();
    super.dispose();
  }

  Future<void> _hold() async {
    if (await _session.take() || !mounted) return;
    _queueAgain();
  }

  void _queueAgain() {
    _session.rejoinQueue();
    openQueue(context, _session, widget.show, replace: true);
  }

  // Scale and pan so that one block, or the whole hall, fills the width.
  void _zoom(String? section) {
    final viewport = _viewport!;
    final left = section == null ? 0.0 : Hall.blockStart(section) - Hall.margin;
    final width = section == null
        ? Hall.size.width
        : Hall.blockWidth(section) + 2 * Hall.margin;
    final scale = viewport.width / width;
    _view.value = Matrix4(
      scale,
      0,
      0,
      0, //
      0,
      scale,
      0,
      0,
      0,
      0,
      1,
      0,
      -left * scale,
      0,
      0,
      1,
    );
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        appBar: AppBar(
          title: Text(l.seatMap),
          bottom: TabBar(
            tabs: [
              Tab(text: l.seatMap),
              Tab(text: l.seatList),
            ],
          ),
        ),
        body: ListenableBuilder(
          listenable: _session,
          builder: (context, _) {
            if (_session.map.version < 0) {
              return Center(child: Text(l.loadingShow));
            }
            return Column(
              children: [
                Expanded(
                  child: TabBarView(
                    // Sideways swipes belong to the map.
                    physics: const NeverScrollableScrollPhysics(),
                    children: [
                      _map(l),
                      SeatList(session: _session),
                    ],
                  ),
                ),
                _bar(l),
              ],
            );
          },
        ),
      ),
    );
  }

  Widget _map(AppLocalizations l) {
    final seats = _session.map.seats.toList();
    final places = [for (final s in seats) SeatPlace.parse(s.label)];
    final painter = HallPainter(
      places: places,
      looks: [for (final s in seats) _session.lookOf(s.id)],
      scheme: Theme.of(context).colorScheme,
      stage: l.stage,
    );

    void tap(TapUpDetails details) {
      for (var i = 0; i < seats.length; i++) {
        final off = details.localPosition - Hall.centreOf(places[i]);
        if (off.dx.abs() <= Hall.pitch / 2 && off.dy.abs() <= Hall.pitch / 2) {
          return _session.toggle(seats[i].id);
        }
      }
    }

    return LayoutBuilder(
      builder: (context, box) {
        final height = min(box.maxHeight, max(180.0, box.maxHeight * 0.55));
        final viewport = Size(box.maxWidth, height);
        if (_viewport != viewport) {
          _viewport = viewport;
          _zoom(viewport.width < 600 ? 'C' : null);
        }
        return Column(
          children: [
            SizedBox.fromSize(
              size: viewport,
              child: InteractiveViewer(
                transformationController: _view,
                constrained: false,
                boundaryMargin: const EdgeInsets.all(200),
                minScale: viewport.width / Hall.size.width,
                maxScale: 4,
                child: GestureDetector(
                  onTapUp: tap,
                  // Screen readers use the list tab.
                  child: RepaintBoundary(
                    child: CustomPaint(
                      key: const Key('hall'),
                      size: Hall.size,
                      painter: painter,
                    ),
                  ),
                ),
              ),
            ),
            Expanded(child: _underMap(l)),
          ],
        );
      },
    );
  }

  Widget _underMap(AppLocalizations l) {
    final prices = [
      for (final p in widget.show.prices)
        '${p.label} ${euros(l.localeName, p.cents)}',
    ].join(' · ');
    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 8,
            children: [
              ActionChip(
                label: Text(l.wholeHall),
                onPressed: () => _zoom(null),
              ),
              for (final s in sections)
                ActionChip(label: Text(s.id), onPressed: () => _zoom(s.id)),
            ],
          ),
          const SizedBox(height: 12),
          const SeatLegend(),
          const SizedBox(height: 12),
          Text('${l.prices}: $prices'),
        ],
      ),
    );
  }

  Widget _bar(AppLocalizations l) {
    final notice = _session.notice;
    final count = _session.picked.length;
    final total = _session.map.seats
        .where((s) => _session.picked.contains(s.id))
        .fold(0, (sum, s) => sum + s.priceCents);
    final expired =
        _session.queue.state is QueuePassExpired && !_session.hasSeats;
    final text = expired
        ? l.passExpired
        : notice == null
        ? null
        : noticeText(l, notice);

    final actions = [
      if (_session.hasSeats)
        FilledButton(
          onPressed: () => openBasket(context, _session),
          child: Text(l.yourSeats),
        )
      else if (expired)
        FilledButton(onPressed: _queueAgain, child: Text(l.rejoin))
      else if (count > 0) ...[
        FilledButton(
          onPressed: _session.taking ? null : _hold,
          child: Text(
            _session.taking
                ? l.holding
                : l.holdSeats(count, euros(l.localeName, total)),
          ),
        ),
        TextButton(
          onPressed: _session.taking ? null : _session.clearPicks,
          child: Text(l.clear),
        ),
      ],
    ];

    return SafeArea(
      top: false,
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.35,
        ),
        child: SingleChildScrollView(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (text != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Semantics(liveRegion: true, child: Text(text)),
                  ),
                ...actions,
              ],
            ),
          ),
        ),
      ),
    );
  }
}
