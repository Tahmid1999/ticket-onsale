import 'dart:convert';

import 'package:cryptography/cryptography.dart';
import 'package:hive_ce/hive.dart';

import '../core/door_store.dart';
import '../core/manifest.dart';

class HiveDoorStore implements DoorStore {
  HiveDoorStore._(this._box);

  /// Each device token gets its own box, so a new join starts at seq 1.
  static Future<HiveDoorStore> open(String token) async {
    final hash = await Sha256().hash(utf8.encode(token));
    final name = base64Url.encode(hash.bytes.sublist(0, 18));
    return HiveDoorStore._(await Hive.openBox<dynamic>('door-$name'));
  }

  final Box<dynamic> _box;

  @override
  Future<ScanRecord> add({
    String? ticketId,
    required DateTime at,
    required ScanResult result,
    bool override = false,
    required int door,
  }) async {
    final record = ScanRecord(
      seq: (_box.get('seq', defaultValue: 0) as int) + 1,
      ticketId: ticketId,
      scannedAt: at,
      result: result,
      override: override,
    );
    final admits =
        result == ScanResult.admitted &&
        ticketId != null &&
        !_box.containsKey('in:$ticketId');
    // One write, so a kill cannot leave a queued scan without its admission.
    await _box.putAll({
      'seq': record.seq,
      'scan:${record.seq}': record.toJson(),
      if (admits)
        'in:$ticketId': {'at': at.toUtc().toIso8601String(), 'door': door},
    });
    await _box.flush();
    return record;
  }

  @override
  Future<Admission?> admission(String ticketId) async {
    final stored = _box.get('in:$ticketId') as Map?;
    if (stored == null) return null;
    return Admission(
      at: DateTime.parse(stored['at'] as String),
      door: stored['door'] as int,
    );
  }

  Iterable<String> _keys(String prefix) =>
      _box.keys.cast<String>().where((key) => key.startsWith(prefix));

  List<int> _queued() => [
    for (final key in _keys('scan:')) int.parse(key.substring(5)),
  ]..sort();

  @override
  Future<List<ScanRecord>> pending({int limit = 200}) async => [
    for (final seq in _queued().take(limit))
      ScanRecord.fromJson(
        Map<String, dynamic>.from(_box.get('scan:$seq') as Map),
      ),
  ];

  @override
  Future<int> pendingCount() async => _keys('scan:').length;

  @override
  Future<int> admittedCount() async => _keys('in:').length;

  @override
  Future<void> confirm(int lastSeq) async {
    await _box.deleteAll([
      for (final seq in _queued())
        if (seq <= lastSeq) 'scan:$seq',
    ]);
    await _box.flush();
  }
}
