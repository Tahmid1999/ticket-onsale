import 'package:flutter_secure_storage/flutter_secure_storage.dart';

abstract interface class SecretStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class SecureStore implements SecretStore {
  const SecureStore([this._storage = const FlutterSecureStorage()]);

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) =>
      _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

/// The API's signed guest cookie, which a phone has to keep by itself.
class Session {
  Session(this._store);

  static const _name = 'to_fan';

  // The http package joins several Set-Cookie headers with commas, and Expires has a
  // comma of its own, so the header cannot simply be split.
  static final _cookie = RegExp('(?:^|,)\\s*$_name=([^;,]*)');

  final SecretStore _store;

  Future<Map<String, String>> headers() async {
    final value = await _store.read(_name);
    return value == null ? {} : {'cookie': '$_name=$value'};
  }

  Future<void> forget() => _store.delete(_name);

  Future<void> absorb(Map<String, String> responseHeaders) async {
    final value = _cookie
        .firstMatch(responseHeaders['set-cookie'] ?? '')
        ?.group(1);
    if (value == null) return;
    if (value.isEmpty) return _store.delete(_name);
    await _store.write(_name, value);
  }
}
