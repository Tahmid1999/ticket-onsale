import 'package:door/core/door_api.dart';
import 'package:door/core/door_store.dart';
import 'package:door/core/manifest.dart';
import 'package:door/core/sync.dart';
import 'package:flutter_test/flutter_test.dart';

class FakeApi implements DoorApi {
  final batches = <({int pending, List<ScanRecord> scans})>[];
  Object? fail;
  String version = 'v1';
  int manifestCalls = 0;

  @override
  Future<BatchReply> sendBatch({
    required DateTime sentAt,
    required int pending,
    required List<ScanRecord> scans,
  }) async {
    batches.add((pending: pending, scans: scans));
    if (fail case final error?) throw error;
    return BatchReply(
      lastSeq: scans.isEmpty ? 0 : scans.last.seq,
      version: version,
    );
  }

  @override
  Future<Manifest> manifest() async {
    manifestCalls++;
    return Manifest.fromJson({
      'show': {
        'id': 'show-1',
        'title': 'Fennel Wren',
        'startsAt': '2026-12-31T19:00:00.000Z',
      },
      'door': 2,
      'version': version,
      'publicKeyPem': '',
      'tickets': <Object>[],
      'revoked': <Object>[],
      'admitted': <Object>[],
    });
  }
}

void main() {
  late MemoryDoorStore store;
  late FakeApi api;
  late DoorSync sync;
  final manifests = <String>[];

  Future<void> scan(int count) async {
    for (var i = 0; i < count; i++) {
      await store.add(
        ticketId: 't-$i',
        at: DateTime.utc(2027),
        result: ScanResult.admitted,
        door: 2,
      );
    }
  }

  setUp(() {
    store = MemoryDoorStore();
    api = FakeApi();
    manifests.clear();
    sync = DoorSync(
      api: api,
      store: store,
      manifestVersion: 'v1',
      onManifest: (m) => manifests.add(m.version),
    );
  });

  test('an empty batch is the heartbeat and waits ten seconds', () async {
    final next = (await sync.tick())!;
    expect(api.batches.single.scans, isEmpty);
    expect(next, const Duration(seconds: 10));
    expect(sync.status.value, SyncStatus.online);
  });

  test('sends at most 200 and says how many are left', () async {
    await scan(250);
    final next = (await sync.tick())!;
    expect(api.batches.single.scans, hasLength(200));
    expect(api.batches.single.pending, 50);
    expect(next, lessThan(const Duration(seconds: 1)));
    await sync.tick();
    expect(await store.pendingCount(), 0);
  });

  test('keeps scans when the network fails and backs off up to 30 s', () async {
    await scan(3);
    api.fail = const DoorOffline();
    final waits = [for (var i = 0; i < 7; i++) (await sync.tick())!.inSeconds];
    expect(waits, [1, 2, 4, 8, 16, 30, 30]);
    expect(await store.pendingCount(), 3);
    expect(sync.status.value, SyncStatus.offline);
    api.fail = null;
    await sync.tick();
    expect(api.batches.last.scans.map((s) => s.seq), [1, 2, 3]);
    expect(sync.status.value, SyncStatus.online);
  });

  test('fetches the manifest again only when the version moved', () async {
    await sync.tick();
    expect(api.manifestCalls, 0);
    api.version = 'v2';
    await sync.tick();
    await sync.tick();
    expect(manifests, ['v2']);
  });

  test('stops and keeps the scans when the device was revoked', () async {
    await scan(1);
    api.fail = const DeviceRevoked();
    expect(await sync.tick(), isNull);
    expect(sync.status.value, SyncStatus.revoked);
    expect(await store.pendingCount(), 1);
  });

  test('scans made while a batch is in flight are not lost', () async {
    await scan(2);
    final flight = sync.tick();
    await scan(1);
    await flight;
    expect(await store.pendingCount(), 1);
    expect((await store.pending()).single.seq, 3);
  });
}
