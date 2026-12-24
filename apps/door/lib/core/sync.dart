import 'dart:async';
import 'dart:math';

import 'package:flutter/foundation.dart';

import 'door_api.dart';
import 'door_store.dart';
import 'manifest.dart';

enum SyncStatus { online, offline, revoked }

class DoorSync {
  DoorSync({
    required this.api,
    required this.store,
    required String manifestVersion,
    required this.onManifest,
    DateTime Function()? now,
  }) : _version = manifestVersion,
       _now = now ?? DateTime.now;

  final DoorApi api;
  final DoorStore store;
  final void Function(Manifest) onManifest;
  final DateTime Function() _now;
  final status = ValueNotifier(SyncStatus.online);
  String _version;
  int _failures = 0;
  Future<Duration?>? _running;

  Future<Duration?> tick() =>
      _running ??= _tick().whenComplete(() => _running = null);

  Future<Duration?> _tick() async {
    try {
      await _exchange();
      _failures = 0;
      final left = await store.pendingCount();
      return left > 0
          ? const Duration(milliseconds: 250)
          : const Duration(seconds: 10);
    } on DeviceRevoked {
      status.value = SyncStatus.revoked;
      return null;
    } on DoorOffline {
      return _backOff();
    } on SlowDown {
      return _backOff();
    } on TimeoutException {
      return _backOff();
    }
  }

  Future<void> _exchange() async {
    final scans = await store.pending();
    final waiting = await store.pendingCount();
    final reply = await api.sendBatch(
      sentAt: _now(),
      pending: waiting - scans.length,
      scans: scans,
    );
    if (scans.isNotEmpty) await store.confirm(scans.last.seq);
    status.value = SyncStatus.online;
    if (reply.version != _version) {
      final manifest = await api.manifest();
      onManifest(manifest);
      _version = manifest.version;
    }
  }

  Duration _backOff() {
    status.value = SyncStatus.offline;
    final seconds = min(30, 1 << min(_failures++, 5));
    return Duration(seconds: seconds);
  }
}
