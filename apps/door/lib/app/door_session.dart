import 'dart:async';

import 'package:flutter/widgets.dart';

import '../core/door_api.dart';
import '../core/door_store.dart';
import '../core/gate.dart';
import '../core/manifest.dart';
import '../core/sync.dart';
import '../data/session_store.dart';

/// One phone standing at one door: judges scans and keeps them flowing out.
class DoorSession extends ChangeNotifier {
  DoorSession({
    required Session session,
    required this.store,
    required SessionStore sessions,
    required DoorApi api,
  }) : _session = session,
       _sessions = sessions {
    _gate = Gate(manifest: session.manifest, store: store);
    _sync = DoorSync(
      api: api,
      store: store,
      manifestVersion: session.manifest.version,
      onManifest: _onManifest,
    );
    _lifecycle = AppLifecycleListener(onResume: () => unawaited(tick()));
    unawaited(tick());
  }

  final DoorStore store;
  final SessionStore _sessions;
  late final DoorSync _sync;
  late final AppLifecycleListener _lifecycle;
  late Gate _gate;
  Session _session;
  Manifest? _waiting;
  Timer? _timer;
  bool _disposed = false;
  bool _scanning = false;

  Verdict? verdict;
  int pending = 0;
  int admitted = 0;

  Manifest get manifest => _session.manifest;
  SyncStatus get status => _sync.status.value;

  Future<void> tick() async {
    _timer?.cancel();
    final next = await _sync.tick();
    await _count();
    if (_disposed || next == null) return;
    _timer?.cancel();
    _timer = Timer(next, tick);
  }

  /// Whether the scan was taken; false while an earlier verdict is open.
  bool offer(String text) {
    if (_scanning || verdict != null) return false;
    unawaited(scan(text));
    return true;
  }

  /// Ignored while an earlier verdict is still on the screen.
  Future<void> scan(String text) async {
    if (_scanning || verdict != null) return;
    _scanning = true;
    try {
      verdict = await _gate.scan(text);
    } finally {
      _scanning = false;
    }
    await _afterScan();
  }

  Future<void> answer({required bool letIn}) async {
    final open = verdict;
    if (open == null || _scanning) return;
    _scanning = true;
    try {
      await _gate.answer(open, letIn: letIn);
      verdict = null;
    } finally {
      _scanning = false;
    }
    await _afterScan();
  }

  void dismiss() {
    verdict = null;
    _useWaitingManifest();
    _notify();
  }

  Future<void> _afterScan() async {
    _useWaitingManifest();
    await _count();
    // Not awaited: the result must not wait for the network.
    unawaited(tick());
  }

  void _onManifest(Manifest manifest) {
    _session = _session.withManifest(manifest);
    unawaited(_sessions.save(_session));
    _waiting = manifest;
    _useWaitingManifest();
  }

  // A wrong-door question is answered by the gate that asked it.
  void _useWaitingManifest() {
    final next = _waiting;
    if (next == null || _scanning || verdict != null) return;
    _gate = Gate(manifest: next, store: store);
    _waiting = null;
  }

  Future<void> _count() async {
    pending = await store.pendingCount();
    admitted = await store.admittedCount();
    _notify();
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _timer?.cancel();
    _lifecycle.dispose();
    super.dispose();
  }
}
