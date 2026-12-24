import 'dart:async';

import '../core/api.dart';
import '../core/api_error.dart';
import '../core/checkout.dart';
import '../core/live_socket.dart';
import '../core/queue.dart';
import '../core/seat_map.dart';
import '../core/server_clock.dart';
import '../core/session.dart';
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
}

class Notice {
  const Notice(this.kind, {this.seats = const [], this.look});

  final NoticeKind kind;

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
  }) : checkout = Checkout(api: api, showId: showId, clock: clock),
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
        }
      case Ticketed():
        map.setOwn(const []);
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
