import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;

import '../core/door_store.dart';
import '../data/hive_door_store.dart';
import '../data/http_door_api.dart';
import '../data/session_store.dart';
import '../screens/camera_view.dart';
import 'door_session.dart';

const _apiUrl = String.fromEnvironment(
  'API_URL',
  defaultValue: 'https://tickets-api.tahmidalavi.com',
);

typedef ApiFor = DoorClient Function(String? token);
typedef CameraBuilder = Widget Function(bool Function(String) onCode);

final apiProvider = Provider<ApiFor>((ref) {
  final client = http.Client();
  ref.onDispose(client.close);
  return (token) => HttpDoorApi(baseUrl: _apiUrl, client: client, token: token);
});

final sessionStoreProvider = Provider<SessionStore>(
  (ref) => throw UnimplementedError('opened in main'),
);

final storeOpenerProvider = Provider<Future<DoorStore> Function(String)>(
  (ref) => HiveDoorStore.open,
);

final cameraProvider = Provider<CameraBuilder>(
  (ref) =>
      (onCode) => CameraView(onCode: onCode),
);

/// Null while the phone has not joined a door.
final doorProvider = AsyncNotifierProvider<DoorController, DoorSession?>(
  DoorController.new,
);

class DoorController extends AsyncNotifier<DoorSession?> {
  DoorSession? _current;

  @override
  Future<DoorSession?> build() async {
    ref.onDispose(() => _current?.dispose());
    final saved = ref.read(sessionStoreProvider).read();
    return saved == null ? null : _open(saved);
  }

  Future<void> join(String code, int door) async {
    final apiFor = ref.read(apiProvider);
    final joined = await apiFor(null).join(code, door);
    final manifest = await apiFor(joined.token).manifest();
    final session = Session(
      token: joined.token,
      deviceId: joined.deviceId,
      manifest: manifest,
    );
    await ref.read(sessionStoreProvider).save(session);
    state = AsyncData(await _open(session));
  }

  /// Unsent scans stay in the old token's box on the phone.
  Future<void> leave() async {
    await ref.read(sessionStoreProvider).clear();
    final old = _current;
    _current = null;
    state = const AsyncData(null);
    old?.dispose();
  }

  Future<DoorSession> _open(Session session) async {
    final store = await ref.read(storeOpenerProvider)(session.token);
    return _current = DoorSession(
      session: session,
      store: store,
      sessions: ref.read(sessionStoreProvider),
      api: ref.read(apiProvider)(session.token),
    );
  }
}
