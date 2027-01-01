import 'models.dart';

/// Why there is no hold any more.
enum CheckoutNotice { released, expired, dropped }

sealed class CheckoutState {
  const CheckoutState();
}

class CheckoutLoading extends CheckoutState {
  const CheckoutLoading();
}

/// The hold could not be looked up; `resume` tries again.
class CheckoutOffline extends CheckoutState {
  const CheckoutOffline();
}

class NoHold extends CheckoutState {
  const NoHold([this.notice]);

  final CheckoutNotice? notice;
}

class Held extends CheckoutState {
  const Held(this.hold);

  final Hold hold;
}

/// The seats are in payment and the card still has to be confirmed.
class Paying extends CheckoutState {
  const Paying(this.hold, this.payment);

  final Hold hold;
  final Payment payment;
}

class AwaitingTicket extends CheckoutState {
  const AwaitingTicket(this.holdId);

  final String holdId;
}

class Ticketed extends CheckoutState {
  const Ticketed(this.tickets);

  final List<Ticket> tickets;
}
