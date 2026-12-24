import 'door_store.dart';
import 'manifest.dart';

class BatchReply {
  const BatchReply({required this.lastSeq, required this.version});

  final int lastSeq;
  final String version;
}

class DoorOffline implements Exception {
  const DoorOffline();
}

class DeviceRevoked implements Exception {
  const DeviceRevoked();
}

class SlowDown implements Exception {
  const SlowDown();
}

abstract interface class DoorApi {
  Future<BatchReply> sendBatch({
    required DateTime sentAt,
    required int pending,
    required List<ScanRecord> scans,
  });

  Future<Manifest> manifest();
}
