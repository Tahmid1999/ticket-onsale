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
  const ShowScreen({super.key, required this.showId});

  final String showId;

  @override
  ConsumerState<ShowScreen> createState() => _ShowScreenState();
}

class _ShowScreenState extends ConsumerState<ShowScreen>
    with WidgetsBindingObserver {
  late final ShowSession _session;
  Show? _show;
  ApiFailure? _failure;

  @override
  void initState() {
    super.initState();
    final api = ref.read(apiProvider);
    _session = ShowSession(
      showId: widget.showId,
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
    WidgetsBinding.instance.addObserver(this);
    unawaited(_load());
  }

  Future<void> _load() async {
    setState(() => _failure = null);
    unawaited(_session.checkout.resume());
    try {
      final show = await ref.read(apiProvider).getShow(widget.showId);
      if (!mounted) return;
      _session.about = show;
      setState(() => _show = show);
    } on ApiFailure catch (e) {
      if (mounted) setState(() => _failure = e);
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _session.resume();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _session.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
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
            onPressed: () => openSettings(context),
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
