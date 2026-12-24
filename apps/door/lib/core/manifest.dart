class Admission {
  const Admission({required this.at, required this.door});

  final DateTime at;
  final int door;
}

class Manifest {
  const Manifest({
    required this.showId,
    required this.title,
    required this.startsAt,
    required this.door,
    required this.version,
    required this.publicKeyPem,
    required this.tickets,
    required this.revoked,
    required this.admitted,
  });

  factory Manifest.fromJson(Map<String, dynamic> json) {
    final show = json['show'] as Map<String, dynamic>;
    return Manifest(
      showId: show['id'] as String,
      title: show['title'] as String,
      startsAt: DateTime.parse(show['startsAt'] as String),
      door: json['door'] as int,
      version: json['version'] as String,
      publicKeyPem: json['publicKeyPem'] as String,
      tickets: {
        for (final t in json['tickets'] as List)
          (t as Map)['id'] as String: t['seat'] as String,
      },
      revoked: {...(json['revoked'] as List).cast<String>()},
      admitted: {
        for (final a in json['admitted'] as List)
          (a as Map)['ticketId'] as String: Admission(
            at: DateTime.parse(a['at'] as String),
            door: a['door'] as int,
          ),
      },
    );
  }

  final String showId;
  final String title;
  final DateTime startsAt;
  final int door;
  final String version;
  final String publicKeyPem;
  final Map<String, String> tickets;
  final Set<String> revoked;
  final Map<String, Admission> admitted;

  Map<String, dynamic> toJson() => {
    'show': {
      'id': showId,
      'title': title,
      'startsAt': startsAt.toUtc().toIso8601String(),
    },
    'door': door,
    'version': version,
    'publicKeyPem': publicKeyPem,
    'tickets': [
      for (final MapEntry(:key, :value) in tickets.entries)
        {'id': key, 'seat': value},
    ],
    'revoked': revoked.toList(),
    'admitted': [
      for (final MapEntry(:key, :value) in admitted.entries)
        {
          'ticketId': key,
          'at': value.at.toUtc().toIso8601String(),
          'door': value.door,
        },
    ],
  };
}
