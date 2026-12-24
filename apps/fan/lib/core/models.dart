/// The API's JSON, field for field.
library;

typedef Json = Map<String, dynamic>;

DateTime? _time(Object? value) =>
    value == null ? null : DateTime.parse(value as String);

enum SeatStatus { free, held, paying, sold }

enum HoldStatus { held, paying }

class Fan {
  Fan.fromJson(Json j)
    : id = j['id'] as String,
      displayName = j['displayName'] as String;

  final String id;
  final String displayName;
}

class PriceTier {
  PriceTier.fromJson(Json j)
    : label = j['label'] as String,
      cents = j['cents'] as int;

  final String label;
  final int cents;
}

class Show {
  Show.fromJson(Json j)
    : id = j['id'] as String,
      title = j['title'] as String,
      startsAt = DateTime.parse(j['startsAt'] as String),
      onSaleAt = DateTime.parse(j['onSaleAt'] as String),
      kind = j['kind'] as String,
      venueName = (j['venue'] as Json)['name'] as String,
      prices = [
        for (final p in j['prices'] as List) PriceTier.fromJson(p as Json),
      ],
      holdMs = j['holdMs'] as int,
      payingMs = j['payingMs'] as int;

  final String id;
  final String title;
  final DateTime startsAt;
  final DateTime onSaleAt;
  final String kind;
  final String venueName;
  final List<PriceTier> prices;
  final int holdMs;
  final int payingMs;
}

class Seat {
  const Seat(this.id, this.label, this.status, this.priceCents, this.door);

  /// Positional, as the API sends it.
  Seat.fromRow(List<dynamic> row)
    : id = row[0] as String,
      label = row[1] as String,
      status = SeatStatus.values.byName(row[2] as String),
      priceCents = row[3] as int,
      door = row[4] as int;

  final String id;
  final String label;
  final SeatStatus status;
  final int priceCents;
  final int door;

  Seat withStatus(SeatStatus next) => Seat(id, label, next, priceCents, door);
}

class SeatSnapshot {
  const SeatSnapshot(this.v, this.seats);

  SeatSnapshot.fromJson(Json j)
    : v = j['v'] as int,
      seats = [for (final r in j['seats'] as List) Seat.fromRow(r as List)];

  final int v;
  final List<Seat> seats;
}

class SeatsMessage {
  const SeatsMessage(this.showId, this.from, this.v, this.changed);

  SeatsMessage.fromJson(Json j)
    : showId = j['showId'] as String,
      from = j['from'] as int,
      v = j['v'] as int,
      changed = {
        for (final c in j['changed'] as List)
          (c as List)[0] as String: SeatStatus.values.byName(c[1] as String),
      };

  final String showId;
  final int from;
  final int v;
  final Map<String, SeatStatus> changed;
}

class Hold {
  const Hold({
    required this.holdId,
    required this.seatIds,
    required this.status,
    this.heldUntil,
    this.payingUntil,
  });

  /// `POST /shows/:id/holds` sends no status; a new hold is always `held`.
  Hold.fromJson(Json j)
    : holdId = j['holdId'] as String,
      seatIds = (j['seatIds'] as List).cast<String>(),
      status = HoldStatus.values.byName(j['status'] as String? ?? 'held'),
      heldUntil = _time(j['heldUntil']),
      payingUntil = _time(j['payingUntil']);

  final String holdId;
  final List<String> seatIds;
  final HoldStatus status;
  final DateTime? heldUntil;
  final DateTime? payingUntil;

  DateTime? get deadline =>
      status == HoldStatus.paying ? payingUntil : heldUntil;
}

sealed class QueueMe {
  const QueueMe();

  factory QueueMe.fromJson(Json j) => j['state'] == 'admitted'
      ? QueueAdmission(j['pass'] as String)
      : QueuePosition(j['aheadOf'] as int, j['etaSec'] as int);
}

class QueueAdmission extends QueueMe {
  const QueueAdmission(this.pass);

  final String pass;
}

class QueuePosition extends QueueMe {
  const QueuePosition(this.aheadOf, this.etaSec);

  final int aheadOf;
  final int etaSec;
}

class Payment {
  Payment.fromJson(Json j)
    : clientSecret = j['clientSecret'] as String,
      provider = j['provider'] as String,
      status = j['status'] as String;

  final String clientSecret;
  final String provider;

  /// The PaymentIntent status, as Stripe names it.
  final String status;

  /// The card went through, or the bank is deciding: there is nothing left to enter.
  bool get paidFor =>
      const {'processing', 'requires_capture', 'succeeded'}.contains(status);
}

class Ticket {
  const Ticket({
    required this.id,
    required this.label,
    required this.door,
    required this.qr,
  });

  Ticket.fromJson(Json j)
    : id = j['id'] as String,
      label = j['label'] as String,
      door = j['door'] as int,
      qr = j['qr'] as String;

  final String id;
  final String label;
  final int door;
  final String qr;

  Json toJson() => {'id': id, 'label': label, 'door': door, 'qr': qr};
}
