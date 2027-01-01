import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/dates.dart';
import '../app/guest_socket.dart';
import '../app/money.dart';
import '../app/providers.dart';
import '../app/routes.dart';
import '../app/show_session.dart';
import '../core/api_error.dart';
import '../core/checkout.dart';
import '../core/models.dart';
import '../l10n/app_localizations.dart';

class ShowScreen extends ConsumerStatefulWidget {
  const ShowScreen({super.key});

  @override
  ConsumerState<ShowScreen> createState() => _ShowScreenState();
}

class _ShowScreenState extends ConsumerState<ShowScreen>
    with WidgetsBindingObserver {
  ShowSession? _opened;
  Show? _show;
  ApiFailure? _failure;
  // The guest was deleted; a new session waits until the fan is back here.
  bool _gone = false;

  // Only read once a show is on screen, and that needs an open session.
  ShowSession get _session => _opened!;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_load());
  }

  ShowSession _open(String showId) {
    final api = ref.read(apiProvider);
    return ShowSession(
      showId: showId,
      api: api,
      clock: ref.read(clockProvider),
      wallet: ref.read(walletProvider),
      notes: ref.read(secretStoreProvider),
      socket: GuestSocket(
        api: api,
        store: ref.read(guestStoreProvider),
        open: ref.read(socketOpenerProvider),
      ),
    );
  }

  Future<void> _load() async {
    setState(() => _failure = null);
    final api = ref.read(apiProvider);
    try {
      final id = _opened?.showId ?? await api.demoShowId();
      if (!mounted) return;
      final session = _opened ??= _open(id);
      unawaited(session.checkout.resume());
      final show = await api.getShow(id);
      if (!mounted) return;
      session.about = show;
      setState(() => _show = show);
    } on ApiFailure catch (e) {
      if (mounted) setState(() => _failure = e);
    }
  }

  void _close() {
    _opened?.dispose();
    setState(() {
      _opened = null;
      _show = null;
      _failure = null;
      _gone = true;
    });
  }

  Future<void> _settings() async {
    await openSettings(context);
    if (!mounted || !_gone) return;
    _gone = false;
    await _load();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) return;
    _opened?.resume();
    unawaited(_renew());
  }

  // The demo gets a new show every week, and the app may sleep through the change.
  Future<void> _renew() async {
    final session = _opened;
    if (session == null) return;
    try {
      final id = await ref.read(apiProvider).demoShowId();
      if (!mounted || id == session.showId) return;
      await session.checkout.resume();
    } on ApiFailure {
      return;
    }
    if (!mounted || _opened != session) return;
    // Other screens are built on this session, and held seats belong to its show.
    final onTop = ModalRoute.of(context)?.isCurrent ?? false;
    final state = session.checkout.state;
    if (!onTop || (state is! NoHold && state is! Ticketed)) return;
    session.dispose();
    setState(() {
      _opened = null;
      _show = null;
    });
    await _load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _opened?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    ref.listen(guestGoneProvider, (_, _) => _close());
    return Scaffold(
      appBar: AppBar(
        title: Text(l.appTitle),
        actions: [
          IconButton(
            tooltip: l.ticketsHeading,
            icon: const Icon(Icons.confirmation_number_outlined),
            onPressed: () => openWallet(context),
          ),
          IconButton(
            tooltip: l.settings,
            icon: const Icon(Icons.settings_outlined),
            onPressed: _settings,
          ),
        ],
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: _show == null ? _waiting(l) : _sale(l, _show!),
          ),
        ),
      ),
    );
  }

  List<Widget> _waiting(AppLocalizations l) {
    final failure = _failure;
    if (failure == null) return [Text(l.loadingShow)];
    final status = failure is ApiError ? failure.status : null;
    return [
      Text(switch (status) {
        404 => l.notFound,
        429 => l.guests,
        _ => l.serverDown,
      }),
      if (status != 404) ...[
        const SizedBox(height: 16),
        FilledButton(onPressed: _load, child: Text(l.retry)),
      ],
    ];
  }

  /// How an earlier purchase ended, above the way into the next one.
  List<Widget> _news(AppLocalizations l) {
    final notice = _session.notice;
    if (_session.checkout.state is Ticketed) {
      return [
        Semantics(liveRegion: true, child: Text(l.ticketsReady)),
        const SizedBox(height: 8),
        OutlinedButton(
          onPressed: () => openWallet(context),
          child: Text(l.ticketsHeading),
        ),
        const SizedBox(height: 16),
      ];
    }
    if (notice?.kind != NoticeKind.payDropped) return const [];
    return [
      Semantics(liveRegion: true, child: Text(l.payDropped)),
      const SizedBox(height: 16),
    ];
  }

  List<Widget> _sale(AppLocalizations l, Show show) {
    final theme = Theme.of(context).textTheme;
    final locale = l.localeName;
    return [
      Semantics(
        header: true,
        child: Text(show.title, style: theme.headlineMedium),
      ),
      const SizedBox(height: 8),
      Text(l.showMeta(show.venueName, showDate(locale, show.startsAt))),
      const SizedBox(height: 24),
      Text(l.prices, style: theme.titleSmall),
      for (final tier in show.prices)
        Text('${tier.label} · ${euros(locale, tier.cents)}'),
      const SizedBox(height: 32),
      ListenableBuilder(
        listenable: _session,
        builder: (context, _) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: _news(l),
        ),
      ),
      if (show.kind == 'race')
        Text(l.raceShow)
      else
        ListenableBuilder(
          listenable: _session,
          builder: (context, _) {
            if (_session.hasSeats) {
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  FilledButton(
                    onPressed: () => openBasket(context, _session),
                    child: Text(l.yourSeats),
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton(
                    onPressed: () => openSeats(context, _session, show),
                    child: Text(l.chooseSeats),
                  ),
                ],
              );
            }
            final straight = _session.pass != null;
            return FilledButton(
              onPressed: () => straight
                  ? openSeats(context, _session, show)
                  : openQueue(context, _session, show),
              child: Text(straight ? l.chooseSeats : l.joinQueue),
            );
          },
        ),
    ];
  }
}
