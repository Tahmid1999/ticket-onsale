import 'dart:convert';

import 'package:hive_ce/hive.dart';

import '../core/manifest.dart';

class Session {
  const Session({
    required this.token,
    required this.deviceId,
    required this.manifest,
  });

  final String token;
  final String deviceId;
  final Manifest manifest;

  Session withManifest(Manifest manifest) =>
      Session(token: token, deviceId: deviceId, manifest: manifest);
}

abstract interface class SessionStore {
  Session? read();

  Future<void> save(Session session);

  Future<void> clear();
}

class HiveSessionStore implements SessionStore {
  HiveSessionStore._(this._box);

  static Future<HiveSessionStore> open() async =>
      HiveSessionStore._(await Hive.openBox<String>('session'));

  final Box<String> _box;

  @override
  Session? read() {
    final stored = _box.get('session');
    if (stored == null) return null;
    final json = jsonDecode(stored) as Map<String, dynamic>;
    return Session(
      token: json['token'] as String,
      deviceId: json['deviceId'] as String,
      manifest: Manifest.fromJson(json['manifest'] as Map<String, dynamic>),
    );
  }

  @override
  Future<void> save(Session session) async {
    await _box.put(
      'session',
      jsonEncode({
        'token': session.token,
        'deviceId': session.deviceId,
        'manifest': session.manifest.toJson(),
      }),
    );
    await _box.flush();
  }

  @override
  Future<void> clear() async {
    await _box.delete('session');
    await _box.flush();
  }
}
