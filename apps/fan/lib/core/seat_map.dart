import 'dart:async';

import 'models.dart';

/// What a fan sees, which is more than the API's status: the API does not say which
/// held seats are this fan's.
enum SeatLook { free, picked, held, yours, paying, sold }

/// The seats of one show as the API last described them.
class SeatMap {
  SeatMap({
    required this.showId,
    required Future<SeatSnapshot> Function() fetch,
    this.retry = const Duration(seconds: 2),
  }) : _fetch = fetch;

  final String showId;
  final Duration retry;
  final Future<SeatSnapshot> Function() _fetch;
  final _changes = StreamController<void>.broadcast();
  final _seats = <String, Seat>{};
  Set<String> _own = {};
  bool _ownPaying = false;
  int _request = 0;
  Timer? _retry;

  /// -1 until the first snapshot.
  int version = -1;

  Iterable<Seat> get seats => _seats.values;

  Stream<void> get changes => _changes.stream;

  Future<void> reload() async {
    _retry?.cancel();
    final mine = ++_request;
    final SeatSnapshot snapshot;
    try {
      snapshot = await _fetch();
    } on Exception {
      if (mine == _request && !_changes.isClosed) _retry = Timer(retry, reload);
      return;
    }
    // Only the newest request may land: a late older one would roll the map back.
    if (mine != _request || _changes.isClosed) return;
    _seats
      ..clear()
      ..addEntries(snapshot.seats.map((s) => MapEntry(s.id, s)));
    version = snapshot.v;
    _changes.add(null);
  }

  /// The rule of `applyDiff` in web/src/live.ts: an older message is ignored, one that
  /// starts past our version means a gap and a reload, anything else is applied,
  /// including our own version again for a batch that arrived late.
  void apply(SeatsMessage message) {
    if (message.showId != showId || version < 0 || message.v < version) return;
    if (message.from > version) {
      unawaited(reload());
      return;
    }
    for (final MapEntry(:key, :value) in message.changed.entries) {
      final seat = _seats[key];
      if (seat != null) _seats[key] = seat.withStatus(value);
    }
    version = message.v;
    _changes.add(null);
  }

  void setOwn(Iterable<String> seatIds, {bool paying = false}) {
    _own = seatIds.toSet();
    _ownPaying = paying;
    if (!_changes.isClosed) _changes.add(null);
  }

  /// [taking] is true while a hold for [picked] is being asked for: the socket can
  /// report them held before the answer arrives.
  SeatLook lookOf(
    String id, {
    Set<String> picked = const {},
    bool taking = false,
  }) {
    final status = _seats[id]!.status;
    if (_own.contains(id) && status != SeatStatus.sold) {
      return _ownPaying ? SeatLook.paying : SeatLook.yours;
    }
    if (taking && picked.contains(id) && status == SeatStatus.held) {
      return SeatLook.picked;
    }
    return switch (status) {
      SeatStatus.free => picked.contains(id) ? SeatLook.picked : SeatLook.free,
      SeatStatus.sold => SeatLook.sold,
      SeatStatus.held || SeatStatus.paying => SeatLook.held,
    };
  }

  void dispose() {
    _retry?.cancel();
    _changes.close();
  }
}
