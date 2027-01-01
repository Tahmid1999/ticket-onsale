import 'dart:async';
import 'dart:convert';

import 'api.dart';
import 'api_error.dart';
import 'live_socket.dart';
import 'models.dart';
import 'server_clock.dart';

sealed class QueueState {
  const QueueState();
}

class QueueJoining extends QueueState {
  const QueueJoining();
}

class QueueWaiting extends QueueState {
  const QueueWaiting(this.ahead, this.etaSec);

  final int ahead;
  final int etaSec;
}

class QueueAdmitted extends QueueState {
  const QueueAdmitted(this.pass, this.expiresAt, {this.ending = false});

  final String pass;
  final DateTime expiresAt;
  final bool ending;
}

/// The pass ran out before it was used.
class QueuePassExpired extends QueueState {
  const QueuePassExpired();
}

/// The place lapsed; rejoining helps.
class QueueDropped extends QueueState {
  const QueueDropped();
}

/// The show is over or unknown; nothing helps.
class QueueEnded extends QueueState {
  const QueueEnded();
}

/// One fan's way through the queue of one show. The socket brings news early; the poll
/// covers a socket that is down and is also the heartbeat that keeps the place.
class QueueMachine {
  QueueMachine({
    required this.api,
    required this.showId,
    required Stream<LiveEvent> events,
    required this.clock,
    this.pollEvery = const Duration(seconds: 3),
    this.warning = const Duration(minutes: 1),
  }) {
    _events = events.listen(_onEvent);
  }

  final Api api;
  final String showId;
  final ServerClock clock;
  final Duration pollEvery;
  final Duration warning;
  late final StreamSubscription<LiveEvent> _events;
  final _changes = StreamController<QueueState>.broadcast();
  Timer? _timer;
  // Raised on every (re)start and on admission, so late answers are dropped.
  int _run = 0;

  QueueState state = const QueueJoining();

  Stream<QueueState> get changes => _changes.stream;

  void start() {
    _timer?.cancel();
    _set(const QueueJoining());
    unawaited(_join(++_run));
  }

  void rejoin() => start();

  bool get _inLine => state is QueueJoining || state is QueueWaiting;

  Future<void> _join(int run) async {
    try {
      await api.ensureFan();
      await api.joinQueue(showId);
    } on ApiFailure catch (e) {
      if (run != _run) return;
      if (e is ApiError && e.status == 404) return _set(const QueueEnded());
      _timer = Timer(pollEvery, () => _join(run));
      return;
    }
    if (run == _run) await _poll(run);
  }

  Future<void> _poll(int run) async {
    try {
      final me = await api.queueMe(showId);
      if (run != _run) return;
      switch (me) {
        case QueueAdmission(:final pass):
          return _admit(pass);
        case QueuePosition(:final aheadOf, :final etaSec):
          _set(QueueWaiting(aheadOf, etaSec));
      }
    } on ApiError catch (e) {
      if (run != _run) return;
      if (e.status == 404) {
        return _set(
          e.code == ApiCode.showEnded
              ? const QueueEnded()
              : const QueueDropped(),
        );
      }
    } on NetworkFailure {
      // The place on screen stays; the next poll refreshes it.
    }
    if (run == _run) _timer = Timer(pollEvery, () => _poll(run));
  }

  void _onEvent(LiveEvent event) {
    if (!_inLine) return;
    if (event is LiveQueuePlace) {
      _set(QueueWaiting(event.position - 1, event.etaSec));
    } else if (event is LiveAdmitted) {
      _admit(event.pass);
    }
  }

  void _admit(String pass) {
    final expiresAt = _expiry(pass);
    if (expiresAt == null) return;
    _run++;
    _timer?.cancel();
    _countDown(pass, expiresAt);
  }

  void _countDown(String pass, DateTime expiresAt) {
    final left = expiresAt.difference(clock.now());
    if (left <= Duration.zero) return _set(const QueuePassExpired());
    final ending = left <= warning;
    _set(QueueAdmitted(pass, expiresAt, ending: ending));
    _timer = Timer(
      ending ? left : left - warning,
      () => _countDown(pass, expiresAt),
    );
  }

  // The claims are read only to know when to stop using the pass; the API verifies it.
  DateTime? _expiry(String pass) {
    try {
      final body = base64Url.normalize(pass.split('.')[1]);
      final claims = jsonDecode(utf8.decode(base64Url.decode(body))) as Json;
      // A socket watching another show as well would hear that show's pass too.
      if (claims['show'] != showId) return null;
      return DateTime.fromMillisecondsSinceEpoch(
        (claims['exp'] as int) * 1000,
        isUtc: true,
      );
    } on Object {
      return null;
    }
  }

  void _set(QueueState next) {
    state = next;
    if (!_changes.isClosed) _changes.add(next);
  }

  void dispose() {
    _run++;
    _timer?.cancel();
    _events.cancel();
    _changes.close();
  }
}
