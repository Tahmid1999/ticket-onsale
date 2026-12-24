import 'door_store.dart';
import 'manifest.dart';
import 'ticket_code.dart';

class Verdict {
  const Verdict(this.result, {this.ticket, this.earlier});

  final ScanResult result;
  final TicketCode? ticket;
  final Admission? earlier;
}

class Gate {
  Gate({required this.manifest, required this.store, DateTime Function()? now})
    : _now = now ?? DateTime.now,
      _verifier = TicketVerifier(manifest.publicKeyPem);

  final Manifest manifest;
  final DoorStore store;
  final DateTime Function() _now;
  final TicketVerifier _verifier;
  Future<void> _tail = Future.value();

  Future<Verdict> scan(String text) => _inTurn(() async {
    final ticket = await _verifier.read(text);
    final verdict = await _judge(ticket);
    // Wrong door waits for the steward's answer before anything is stored.
    if (verdict.result != ScanResult.wrongDoor) {
      await _record(ticket, verdict.result);
    }
    return verdict;
  });

  Future<void> answer(Verdict verdict, {required bool letIn}) =>
      _inTurn(() async {
        final ticket = verdict.ticket;
        // A second tap on "let in" must not count the same person twice.
        if (letIn && await store.admission(ticket!.id) != null) return;
        await _record(
          ticket,
          letIn ? ScanResult.admitted : ScanResult.wrongDoor,
          override: letIn,
        );
      });

  Future<Verdict> _judge(TicketCode? ticket) async {
    if (ticket == null) return const Verdict(ScanResult.forged);
    Verdict verdict(ScanResult result, [Admission? earlier]) =>
        Verdict(result, ticket: ticket, earlier: earlier);

    if (ticket.showId != manifest.showId) return verdict(ScanResult.otherShow);
    if (manifest.revoked.contains(ticket.id)) {
      return verdict(ScanResult.revoked);
    }
    final here = await store.admission(ticket.id);
    final elsewhere = manifest.admitted[ticket.id];
    final earlier =
        here == null || (elsewhere != null && elsewhere.at.isBefore(here.at))
        ? elsewhere
        : here;
    if (earlier != null) return verdict(ScanResult.duplicate, earlier);
    if (ticket.door != manifest.door) return verdict(ScanResult.wrongDoor);
    return verdict(ScanResult.admitted);
  }

  Future<void> _record(
    TicketCode? ticket,
    ScanResult result, {
    bool override = false,
  }) => store.add(
    ticketId: ticket?.id,
    at: _now(),
    result: result,
    override: override,
    door: manifest.door,
  );

  // One at a time, so two reads of one ticket cannot both find it unused.
  Future<T> _inTurn<T>(Future<T> Function() task) {
    final next = _tail.then((_) => task());
    _tail = next.then<void>((_) {}, onError: (_) {});
    return next;
  }
}
