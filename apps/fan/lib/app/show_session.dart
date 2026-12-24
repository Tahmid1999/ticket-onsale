import 'dart:async';

import '../core/api.dart';
import '../core/api_error.dart';
import '../core/checkout.dart';
import '../core/live_socket.dart';
import '../core/models.dart';
import '../core/wallet.dart';
import '../core/queue.dart';
import '../core/seat_map.dart';
import '../core/server_clock.dart';
import '../core/session.dart';
import 'card_sheet.dart';
import 'providers.dart';
import 'package:flutter/foundation.dart';

const maxSeats = 6;

/// The socket of one guest. The cookie is read at the handshake only, so it is opened
/// after the guest exists and opened again when the guest changes.
class GuestSocket implements LiveSocket {
  GuestSocket({required this.api, required this.store, required this.open}) {
    _guest = store.changes.listen((_) {
      if (_watched.isNotEmpty) connect();
    });
  }

  final Api api;
  final GuestStore store;
  final SocketOpener open;
  final _events = StreamController<LiveEvent>.broadcast(sync: true);
  final _watched = <String>{};
  late final StreamSubscription<void> _guest;
  StreamSubscription<LiveEvent>? _forward;
  LiveSocket? _inner;
  String? _cookie;
  Future<void> _last = Future.value();

  @override
  Stream<LiveEvent> get events => _events.stream;

  @override
  void watch(String showId) {
    _watched.add(showId);
    _inner == null ? connect() : _inner!.watch(showId);
  }

  // Opening may have failed without network.
  void retry() {
    if (_inner == null && _watched.isNotEmpty) connect();
  }

  // One at a time, or two callers would open two sockets.
  void connect() => _last = _last.then((_) => _connect());

  Future<void> _connect() async {
    try {
      await api.ensureFan();
    } on ApiFailure {
      return;
    }
    final headers = await Session(store).headers();
    if (_events.isClosed) return;
    if (_inner != null && headers['cookie'] == _cookie) return;
    unawaited(_forward?.cancel());
    _inner?.dispose();
    _cookie = headers['cookie'];
    final socket = _inner = open(api.base, headers);
    _forward = socket.events.listen(_events.add);
    _watched.forEach(socket.watch);
  }

  @override
  void dispose() {
    _guest.cancel();
    _forward?.cancel();
    _inner?.dispose();
    _events.close();
  }
}

enum NoticeKind {
  limit,
  unavailable,
  lost,
  hasHold,
  taken,
  activeHold,
  network,
  released,
  expired,
  passExpired,
  payDropped,
  checkouts,
  declined,
}

class Notice {
  const Notice(this.kind, {this.seats = const [], this.look, this.reason});

  final NoticeKind kind;

  /// The card sheet's own words for a refusal.
  final String? reason;

  /// Seat labels as the API writes them.
  final List<String> seats;
  final SeatLook? look;
}

/// Everything about one show while its screen is open.
class ShowSession extends ChangeNotifier {
  ShowSession({
    required this.showId,
    required Api api,
    required ServerClock clock,
    required this.socket,
    required this.wallet,
    required this.notes,
  }) : _api = api,
       checkout = Checkout(api: api, showId: showId, clock: clock),
       map = SeatMap(showId: showId, fetch: () => api.getSeats(showId)),
       queue = QueueMachine(
         api: api,
         showId: showId,
         events: socket.events,
         clock: clock,
       ) {
    _subscriptions = [
      socket.events.listen(_onEvent),
      checkout.changes.listen(_onCheckout),
      map.changes.listen((_) => _onMap()),
      queue.changes.listen((_) => notifyListeners()),
    ];
  }

  final String showId;
  final LiveSocket socket;
  final Wallet wallet;
  final Api _api;

  /// Remembers on disk that a payment was open, to explain its end after a restart.
  final SecretStore notes;
  WalletShow? _about;

  /// A pay request or the card sheet is open.
  bool busy = false;
  final Checkout checkout;
  final SeatMap map;
  final QueueMachine queue;
  late final List<StreamSubscription<void>> _subscriptions;
  final picked = <String>{};
  bool taking = false;
  bool _queued = false;
  bool _disposed = false;
  Notice? notice;

  String? get pass => switch (queue.state) {
    QueueAdmitted(:final pass) => pass,
    _ => null,
  };

  bool get hasSeats => switch (checkout.state) {
    Held() || Paying() || AwaitingTicket() => true,
    _ => false,
  };

  /// What a saved ticket says about the show. It may arrive after the tickets did.
  set about(Show show) {
    _about = WalletShow(show.title, show.venueName, show.startsAt);
    final state = checkout.state;
    if (state is Ticketed) unawaited(_keep(state.tickets));
  }

  Future<void> _keep(List<Ticket> tickets) async {
    try {
      final fan = await _api.ensureFan();
      await wallet.save(showId, fan.id, tickets, show: _about);
    } on ApiFailure {
      // The wallet asks the server itself the next time it opens.
    }
  }

  Future<void> startPayment() => _working(checkout.pay);

  /// The stub bank stands in for the card sheet on a server without Stripe.
  Future<void> payWithStub(String clientSecret) => _working(() async {
    try {
      await _api.stubAuthorize(clientSecret);
    } on ApiError catch (e) {
      // Authorized already, before the app was closed.
      if (e.status != 409) rethrow;
    }
    await _cardDone();
  });

  Future<void> payByCard(CardSheet sheet) => _working(() async {
    final state = checkout.state;
    if (state is! Paying) return;
    try {
      if (await sheet.pay(state.payment.clientSecret)) await _cardDone();
    } on CardRefused catch (e) {
      _say(Notice(NoticeKind.declined, reason: e.reason));
    }
  });

  // The sheet covers the app: the hold may have run out meanwhile, or coming back
  // may have restarted the lookup.
  Future<void> _cardDone() async {
    if (checkout.state is! Paying) await checkout.resume();
    await checkout.cardConfirmed();
    if (checkout.state is NoHold) _say(const Notice(NoticeKind.payDropped));
  }

  Future<void> _working(Future<void> Function() step) async {
    if (busy) return;
    busy = true;
    _say(null);
    try {
      await step();
    } on ApiError catch (e) {
      _say(
        Notice(
          e.code == ApiCode.tooManyCheckouts
              ? NoticeKind.checkouts
              : NoticeKind.network,
        ),
      );
    } on NetworkFailure {
      _say(const Notice(NoticeKind.network));
    } finally {
      busy = false;
      if (!_disposed) notifyListeners();
    }
  }

  Future<void> _remember(CheckoutState state) async {
    final key = 'paying.$showId';
    switch (state) {
      case Paying() || AwaitingTicket():
        await notes.write(key, '1');
      case NoHold(notice: null):
        if (await notes.read(key) == null) return;
        await notes.delete(key);
        _say(const Notice(NoticeKind.payDropped));
      case NoHold() || Ticketed():
        await notes.delete(key);
      case CheckoutLoading() || CheckoutOffline() || Held():
        break;
    }
  }

  SeatLook lookOf(String id) => map.lookOf(id, picked: picked, taking: taking);

  List<String> labelsOf(Iterable<String> ids) {
    final labels = {for (final s in map.seats) s.id: s.label};
    return [for (final id in ids) ?labels[id]];
  }

  void joinQueue() {
    socket.watch(showId);
    if (_queued) return;
    _queued = true;
    queue.start();
  }

  void rejoinQueue() {
    notice = null;
    queue.rejoin();
  }

  void openSeats() {
    socket.watch(showId);
    if (map.version < 0) unawaited(map.reload());
  }

  /// After the phone slept: diffs were missed and Android may have stopped the poll.
  void resume() {
    if (map.version >= 0) unawaited(map.reload());
    unawaited(checkout.resume());
    if (socket case final GuestSocket guest) guest.retry();
    final state = queue.state;
    if (_queued && (state is QueueJoining || state is QueueWaiting)) {
      queue.start();
    }
  }

  void toggle(String id) {
    final look = lookOf(id);
    final seats = labelsOf([id]);
    if (hasSeats) {
      _say(const Notice(NoticeKind.hasHold));
    } else if (look == SeatLook.picked) {
      picked.remove(id);
      _say(null);
    } else if (look != SeatLook.free) {
      _say(Notice(NoticeKind.unavailable, seats: seats, look: look));
    } else if (picked.length >= maxSeats) {
      _say(const Notice(NoticeKind.limit));
    } else {
      picked.add(id);
      _say(null);
    }
  }

  void clearPicks() {
    picked.clear();
    _say(null);
  }

  /// False when the fan has no valid pass and has to queue again.
  Future<bool> take() async {
    final admission = pass;
    if (admission == null) return false;
    final chosen = picked.toList();
    taking = true;
    _say(null);
    try {
      await checkout.take(chosen, admission);
      picked.clear();
      final state = checkout.state;
      if (state is Held &&
          !setEquals(state.hold.seatIds.toSet(), {...chosen})) {
        notice = const Notice(NoticeKind.activeHold);
      }
    } on ApiError catch (e) {
      if (e.status == 401) return false;
      if (e.code == ApiCode.taken) {
        final gone = e.seatIds.isEmpty ? chosen : e.seatIds;
        picked.removeAll(gone);
        notice = Notice(NoticeKind.taken, seats: labelsOf(gone));
        unawaited(map.reload());
      } else {
        notice = Notice(
          e.code == ApiCode.tooMany ? NoticeKind.limit : NoticeKind.network,
        );
      }
    } on NetworkFailure {
      notice = const Notice(NoticeKind.network);
      // The request may have arrived, so ask what the server has.
      unawaited(checkout.resume());
    } finally {
      taking = false;
      if (!_disposed) notifyListeners();
    }
    return true;
  }

  Future<void> release() async {
    try {
      await checkout.release();
    } on ApiFailure {
      _say(const Notice(NoticeKind.network));
    }
  }

  void _say(Notice? next) {
    if (_disposed) return;
    notice = next;
    notifyListeners();
  }

  void _onEvent(LiveEvent event) {
    if (event is LiveSeats) map.apply(event.message);
    if (event is LiveConnected && map.version >= 0) unawaited(map.reload());
  }

  void _onCheckout(CheckoutState state) {
    unawaited(_remember(state));
    switch (state) {
      case Held(:final hold):
        picked.clear();
        map.setOwn(hold.seatIds);
      case Paying(:final hold):
        picked.clear();
        map.setOwn(hold.seatIds, paying: true);
      case NoHold(notice: final why):
        map.setOwn(const []);
        if (why == CheckoutNotice.released) {
          notice = const Notice(NoticeKind.released);
        } else if (why == CheckoutNotice.expired) {
          notice = const Notice(NoticeKind.expired);
        } else if (why == CheckoutNotice.dropped) {
          notice = const Notice(NoticeKind.payDropped);
        }
      case Ticketed(:final tickets):
        map.setOwn(const []);
        unawaited(_keep(tickets));
      case CheckoutLoading() || CheckoutOffline() || AwaitingTicket():
        break;
    }
    notifyListeners();
  }

  void _onMap() {
    if (!taking && map.version >= 0) {
      final gone = [
        for (final id in picked)
          if (lookOf(id) != SeatLook.picked) id,
      ];
      if (gone.isNotEmpty) {
        picked.removeAll(gone);
        notice = Notice(NoticeKind.lost, seats: labelsOf(gone));
      }
    }
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    for (final s in _subscriptions) {
      s.cancel();
    }
    queue.dispose();
    checkout.dispose();
    map.dispose();
    socket.dispose();
    super.dispose();
  }
}
