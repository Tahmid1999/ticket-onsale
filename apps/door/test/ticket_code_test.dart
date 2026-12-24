import 'dart:convert';
import 'dart:io';

import 'package:door/core/ticket_code.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final fixtures =
      jsonDecode(File('test/fixtures/tickets.json').readAsStringSync())
          as Map<String, dynamic>;
  final verifier = TicketVerifier(fixtures['publicKeyPem'] as String);
  String qr(String name) => fixtures[name] as String;

  test('reads a ticket the api signed', () async {
    final ticket = await verifier.read(qr('good'));
    expect(ticket, isNotNull);
    expect(ticket!.id, 't-1');
    expect(ticket.showId, 'show-1');
    expect(ticket.door, 2);
    expect(ticket.seat, 'C-4-07');
  });

  test('refuses a changed body under the old signature', () async {
    final [body, sig] = qr('good').split('.');
    final json = utf8.decode(base64Url.decode(base64Url.normalize(body)));
    final forged = base64Url
        .encode(utf8.encode(json.replaceFirst('C-4-07', 'C-1-01')))
        .replaceAll('=', '');
    expect(await verifier.read('$forged.$sig'), isNull);
  });

  test('refuses another ticket\'s signature', () async {
    final body = qr('good').split('.').first;
    final sig = qr('refunded').split('.').last;
    expect(await verifier.read('$body.$sig'), isNull);
  });

  test('refuses text that is not a ticket', () async {
    for (final text in [
      '',
      '.',
      'a.b.c',
      'https://example.com',
      'x.y',
      '٣.٤',
    ]) {
      expect(await verifier.read(text), isNull, reason: text);
    }
  });

  test('refuses a format version it does not know', () async {
    expect(await verifier.read(qr('newerFormat')), isNull);
  });

  test('ignores spaces around a pasted ticket', () async {
    expect((await verifier.read('  ${qr('good')}\n'))?.id, 't-1');
  });

  test('says a seat the way a steward would', () async {
    final ticket = await verifier.read(qr('good'));
    expect(ticket!.seatText, 'Block C · Row 4 · Seat 7');
  });
}
