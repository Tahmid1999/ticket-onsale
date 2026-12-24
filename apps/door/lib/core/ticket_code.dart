import 'dart:convert';

import 'package:cryptography/cryptography.dart';

class TicketCode {
  const TicketCode({
    required this.id,
    required this.showId,
    required this.door,
    required this.seat,
  });

  final String id;
  final String showId;
  final int door;
  final String seat;

  String get seatText {
    final label = RegExp(r'^([^-]+)-(\d+)-(\d+)$').firstMatch(seat);
    if (label == null) return seat;
    final row = int.parse(label[2]!);
    final number = int.parse(label[3]!);
    return 'Block ${label[1]} · Row $row · Seat $number';
  }
}

class TicketVerifier {
  TicketVerifier(this.publicKeyPem);

  final String publicKeyPem;

  late final SimplePublicKey _key = _parseKey();

  // An SPKI Ed25519 key ends with the 32 raw key bytes.
  SimplePublicKey _parseKey() {
    final der = base64.decode(
      publicKeyPem.replaceAll(RegExp(r'-----[^-]+-----|\s'), ''),
    );
    return SimplePublicKey(
      der.sublist(der.length - 32),
      type: KeyPairType.ed25519,
    );
  }

  Future<TicketCode?> read(String text) async {
    try {
      final parts = text.trim().split('.');
      if (parts.length != 2 || parts.any((p) => p.isEmpty)) return null;
      final [body, signature] = parts;
      final genuine = await Ed25519().verify(
        utf8.encode(body),
        signature: Signature(_decode(signature), publicKey: _key),
      );
      if (!genuine) return null;
      return switch (jsonDecode(utf8.decode(_decode(body)))) {
        {
          't': final String id,
          's': final String showId,
          'd': final int door,
          'seat': final String seat,
          'v': 1,
        } =>
          TicketCode(id: id, showId: showId, door: door, seat: seat),
        _ => null,
      };
    } catch (_) {
      // Scanned text is untrusted and the decoders throw Errors as well as Exceptions.
      return null;
    }
  }

  static List<int> _decode(String part) =>
      base64Url.decode(base64Url.normalize(part));
}
