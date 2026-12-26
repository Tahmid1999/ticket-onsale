import 'dart:async';

import '../core/api.dart';
import '../core/api_error.dart';
import '../core/live_socket.dart';
import '../core/session.dart';
import 'providers.dart';

/// The socket of one guest. The cookie is read at the handshake only, so it is opened
/// after the guest exists and opened again when the guest changes.
class GuestSocket implements LiveSocket {
  GuestSocket({required this.api, required this.store, required this.open}) {
    _guest = store.changes.listen((_) async {
      // A cookie that was removed must not bring a new guest into being.
      if ((await Session(store).headers()).isEmpty) return;
      if (_watched.isNotEmpty) connect();
    });
  }

  final Api api;
  final GuestStore store;
  final SocketOpener open;
  final _events = StreamController<LiveEvent>.broadcast(sync: true);
  final _watched = <String>{};
  late final StreamSubscription<void> _guest;
  StreamSubscription<LiveEvent>? _forward;
  LiveSocket? _inner;
  String? _cookie;
  Future<void> _last = Future.value();

  @override
  Stream<LiveEvent> get events => _events.stream;

  @override
  void watch(String showId) {
    _watched.add(showId);
    _inner == null ? connect() : _inner!.watch(showId);
  }

  // Opening may have failed without network.
  void retry() {
    if (_inner == null && _watched.isNotEmpty) connect();
  }

  // One at a time, or two callers would open two sockets.
  void connect() => _last = _last.then((_) => _connect());

  Future<void> _connect() async {
    try {
      await api.ensureFan();
    } on ApiFailure {
      return;
    }
    final headers = await Session(store).headers();
    if (_events.isClosed) return;
    if (_inner != null && headers['cookie'] == _cookie) return;
    unawaited(_forward?.cancel());
    _inner?.dispose();
    _cookie = headers['cookie'];
    final socket = _inner = open(api.base, headers);
    _forward = socket.events.listen(_events.add);
    _watched.forEach(socket.watch);
  }

  @override
  void dispose() {
    _guest.cancel();
    _forward?.cancel();
    _inner?.dispose();
    _events.close();
  }
}
