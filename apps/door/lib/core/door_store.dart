import 'manifest.dart';

enum ScanResult {
  admitted('admitted'),
  duplicate('duplicate'),
  revoked('revoked'),
  wrongDoor('wrong_door'),
  otherShow('other_show'),
  forged('forged');

  const ScanResult(this.wire);

  final String wire;
}

class ScanRecord {
  const ScanRecord({
    required this.seq,
    this.ticketId,
    required this.scannedAt,
    required this.result,
    required this.override,
  });

  factory ScanRecord.fromJson(Map<String, dynamic> json) => ScanRecord(
    seq: json['seq'] as int,
    ticketId: json['ticketId'] as String?,
    scannedAt: DateTime.parse(json['scannedAt'] as String),
    result: ScanResult.values.firstWhere((r) => r.wire == json['result']),
    override: json['override'] as bool,
  );

  final int seq;
  final String? ticketId;
  final DateTime scannedAt;
  final ScanResult result;
  final bool override;

  Map<String, dynamic> toJson() => {
    'seq': seq,
    'ticketId': ?ticketId,
    'scannedAt': scannedAt.toUtc().toIso8601String(),
    'result': result.wire,
    'override': override,
  };
}

abstract interface class DoorStore {
  Future<ScanRecord> add({
    String? ticketId,
    required DateTime at,
    required ScanResult result,
    bool override = false,
    required int door,
  });

  Future<Admission?> admission(String ticketId);

  Future<List<ScanRecord>> pending({int limit = 200});

  Future<int> pendingCount();

  Future<int> admittedCount();

  Future<void> confirm(int lastSeq);
}

class MemoryDoorStore implements DoorStore {
  final _pending = <ScanRecord>[];
  final _admissions = <String, Admission>{};
  var _seq = 0;

  @override
  Future<ScanRecord> add({
    String? ticketId,
    required DateTime at,
    required ScanResult result,
    bool override = false,
    required int door,
  }) async {
    final record = ScanRecord(
      seq: ++_seq,
      ticketId: ticketId,
      scannedAt: at,
      result: result,
      override: override,
    );
    _pending.add(record);
    if (result == ScanResult.admitted && ticketId != null) {
      _admissions.putIfAbsent(ticketId, () => Admission(at: at, door: door));
    }
    return record;
  }

  @override
  Future<Admission?> admission(String ticketId) async => _admissions[ticketId];

  @override
  Future<List<ScanRecord>> pending({int limit = 200}) async =>
      _pending.take(limit).toList();

  @override
  Future<int> pendingCount() async => _pending.length;

  @override
  Future<int> admittedCount() async => _admissions.length;

  @override
  Future<void> confirm(int lastSeq) async =>
      _pending.removeWhere((r) => r.seq <= lastSeq);
}
