import 'dart:async';

import 'api.dart';
import 'api_error.dart';
import 'checkout_state.dart';
import 'models.dart';
import 'server_clock.dart';

export 'checkout_state.dart';

/// One fan's purchase for one show, from a hold to tickets. Everything it knows comes
/// from the API, so it can start over after the app was killed at any point.
class Checkout {
  Checkout({
    required this.api,
    required this.showId,
    required this.clock,
    this.ticketPoll = const Duration(seconds: 1),
    this.lapsePoll = const Duration(seconds: 3),
    this.retry = const Duration(seconds: 5),
  });

  final Api api;
  final String showId;
  final ServerClock clock;
  final Duration ticketPoll;
  final Duration lapsePoll;
  final Duration retry;
  final _changes = StreamController<CheckoutState>.broadcast();
  Timer? _timer;
  // Raised on every state change, so an answer to an older question is dropped.
  int _run = 0;
  // Tickets the fan had before this purchase, to tell a new one from an old one.
  int _ticketsBefore = 0;

  CheckoutState state = const CheckoutLoading();

  Stream<CheckoutState> get changes => _changes.stream;

  /// Time left on the hold or the pay window, on the server's clock.
  Duration get remaining {
    final deadline = switch (state) {
      Held(:final hold) || Paying(:final hold) => hold.deadline,
      _ => null,
    };
    final left = deadline?.difference(clock.now()) ?? Duration.zero;
    return left.isNegative ? Duration.zero : left;
  }

  Future<void> resume() async {
    _set(const CheckoutLoading());
    final run = _run;
    try {
      await api.ensureFan();
      // Tickets before the hold: with a hold still there, the sale had not happened
      // when the tickets were read.
      final before = await api.myTickets(showId);
      final hold = await api.myHold(showId);
      if (run != _run) return;
      if (hold != null) {
        _ticketsBefore = before.length;
        return await _enter(hold);
      }
      final tickets = await api.myTickets(showId);
      if (run != _run) return;
      tickets.isEmpty ? _set(const NoHold()) : _ticketed(tickets);
    } on ApiFailure {
      if (run == _run) _set(const CheckoutOffline());
    }
  }

  /// Throws what the API refused, except a hold the fan turns out to have already.
  Future<void> take(List<String> seatIds, String pass) async {
    try {
      final hold = await api.takeHold(showId, seatIds, pass);
      _set(Held(hold));
      _watch(hold);
    } on ApiError catch (e) {
      if (e.code != ApiCode.activeHold) rethrow;
      await resume();
    }
  }

  Future<void> release() async {
    final hold = switch (state) {
      Held(:final hold) => hold,
      _ => null,
    };
    if (hold == null) return;
    try {
      await api.releaseHold(hold.holdId);
      _set(const NoHold(CheckoutNotice.released));
    } on ApiError catch (e) {
      if (e.status != 409) rethrow;
      await resume();
    }
  }

  /// Moves the hold into payment. Afterwards the state is [Paying] and the screen shows
  /// the card sheet for its client secret.
  Future<void> pay() async {
    final hold = switch (state) {
      Held(:final hold) || Paying(:final hold) => hold,
      _ => null,
    };
    if (hold == null) return;
    try {
      final payment = await api.pay(hold.holdId);
      // /pay sends no deadline; the hold has the new one.
      final fresh = await api.myHold(showId);
      if (fresh == null) return await resume();
      _card(fresh, payment);
    } on ApiError catch (e) {
      if (e.code == ApiCode.expired) {
        _set(const NoHold(CheckoutNotice.expired));
      } else if (e.code == ApiCode.notActive) {
        await resume();
      } else {
        rethrow;
      }
    }
  }

  /// The card sheet reported success. The API asks Stripe itself, so this is only a
  /// nudge, and the webhook or the sweeper would finish the order without it.
  Future<void> cardConfirmed() async {
    final hold = switch (state) {
      Held(:final hold) || Paying(:final hold) => hold,
      _ => null,
    };
    if (hold != null) await _confirm(hold.holdId);
  }

  Future<void> _enter(Hold hold) async {
    if (hold.status == HoldStatus.held) {
      _set(Held(hold));
      return _watch(hold);
    }
    final run = _run;
    // The same hold has the same intent, so this hands back what was already made.
    final payment = await api.pay(hold.holdId);
    if (run == _run) _card(hold, payment);
  }

  void _card(Hold hold, Payment payment) {
    if (payment.paidFor) {
      unawaited(_confirm(hold.holdId));
      return;
    }
    _set(Paying(hold, payment));
    _watch(hold);
  }

  Future<void> _confirm(String holdId) async {
    _set(AwaitingTicket(holdId));
    final run = _run;
    try {
      await api.confirmed(holdId);
    } on ApiFailure {
      // The ticket poll below finds out what happened.
    }
    if (run == _run) _later(ticketPoll, _awaitTicket);
  }

  Future<void> _awaitTicket() async {
    final run = _run;
    try {
      final hold = await api.myHold(showId);
      if (hold == null) {
        final tickets = await api.myTickets(showId);
        if (run != _run) return;
        return tickets.length > _ticketsBefore
            ? _ticketed(tickets)
            : _set(const NoHold(CheckoutNotice.dropped));
      }
      if (run == _run) _later(ticketPoll, _awaitTicket);
    } on ApiFailure {
      if (run == _run) _later(retry, _awaitTicket);
    }
  }

  void _watch(Hold hold) {
    final deadline = hold.deadline;
    if (deadline == null) return;
    final left = deadline.difference(clock.now());
    _later(left > Duration.zero ? left : lapsePoll, _lapsed);
  }

  // At zero the hold may be swept, extended while the bank decides, or sold.
  Future<void> _lapsed() async {
    final run = _run;
    try {
      final hold = await api.myHold(showId);
      if (run != _run) return;
      if (hold == null) {
        final tickets = await api.myTickets(showId);
        if (run != _run) return;
        return tickets.length > _ticketsBefore
            ? _ticketed(tickets)
            : _set(const NoHold(CheckoutNotice.expired));
      }
      final current = state;
      if (current is Paying && hold.status == HoldStatus.paying) {
        _set(Paying(hold, current.payment));
        return _watch(hold);
      }
      await _enter(hold);
    } on ApiFailure {
      if (run == _run) _later(lapsePoll, _lapsed);
    }
  }

  void _ticketed(List<Ticket> tickets) {
    _ticketsBefore = tickets.length;
    _set(Ticketed(tickets));
  }

  void _later(Duration wait, Future<void> Function() step) {
    _timer?.cancel();
    _timer = Timer(wait, step);
  }

  void _set(CheckoutState next) {
    if (_changes.isClosed) return;
    _run++;
    _timer?.cancel();
    state = next;
    _changes.add(next);
  }

  void dispose() {
    _run++;
    _timer?.cancel();
    _changes.close();
  }
}
