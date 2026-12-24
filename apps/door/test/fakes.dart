import 'dart:convert';
import 'dart:io';

import 'package:door/app/app.dart';
import 'package:door/app/providers.dart';
import 'package:door/core/door_api.dart';
import 'package:door/core/door_store.dart';
import 'package:door/core/manifest.dart';
import 'package:door/data/http_door_api.dart';
import 'package:door/data/session_store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

final fixtures =
    jsonDecode(File('test/fixtures/tickets.json').readAsStringSync())
        as Map<String, dynamic>;

String qr(String name) => fixtures[name] as String;

Manifest sampleManifest() => Manifest.fromJson({
  'show': {
    'id': 'show-1',
    'title': 'Fennel Wren',
    'startsAt': '2026-12-31T19:00:00.000Z',
  },
  'door': 2,
  'version': 'v1',
  'publicKeyPem': fixtures['publicKeyPem'],
  'tickets': <Object>[],
  'revoked': ['t-3'],
  'admitted': <Object>[],
});

class FakeApi implements DoorClient {
  Object? fail;
  final sent = <ScanRecord>[];

  void _check() {
    if (fail case final error?) throw error;
  }

  @override
  Future<FoundShow> lookup(String code) async {
    _check();
    return FoundShow(
      title: 'Fennel Wren',
      startsAt: DateTime.utc(2026, 12, 31, 19),
      workspace: 'North Hall',
      doors: const [1, 2],
    );
  }

  @override
  Future<Joined> join(String code, int door) async {
    _check();
    return const Joined(token: 'token-a', deviceId: 'dev-1');
  }

  @override
  Future<Manifest> manifest() async {
    _check();
    return sampleManifest();
  }

  @override
  Future<BatchReply> sendBatch({
    required DateTime sentAt,
    required int pending,
    required List<ScanRecord> scans,
  }) async {
    _check();
    sent.addAll(scans);
    return BatchReply(
      lastSeq: scans.isEmpty ? 0 : scans.last.seq,
      version: 'v1',
    );
  }
}

class MemorySessionStore implements SessionStore {
  Session? saved;

  @override
  Session? read() => saved;

  @override
  Future<void> save(Session session) async => saved = session;

  @override
  Future<void> clear() async => saved = null;
}

/// Everything the app needs, without network, disk or camera.
class Harness {
  final api = FakeApi();
  final sessions = MemorySessionStore();
  final store = MemoryDoorStore();
  bool Function(String)? camera;

  void joined() => sessions.saved = Session(
    token: 'token-a',
    deviceId: 'dev-1',
    manifest: sampleManifest(),
  );

  Widget app() => ProviderScope(
    overrides: [
      apiProvider.overrideWithValue((_) => api),
      sessionStoreProvider.overrideWithValue(sessions),
      storeOpenerProvider.overrideWithValue((_) async => store),
      cameraProvider.overrideWithValue((onCode) {
        camera = onCode;
        return const SizedBox.expand();
      }),
    ],
    child: const DoorApp(),
  );

  Future<void> open(WidgetTester tester) async {
    await tester.pumpWidget(app());
    await settle(tester);
  }

  /// Signature checks finish on real async, outside the test clock.
  Future<void> scan(WidgetTester tester, String text) async {
    camera!(text);
    await settle(tester);
  }

  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 5; i++) {
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 10)),
      );
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

  /// Unmounts so the sync timer does not outlive the test.
  Future<void> close(WidgetTester tester) =>
      tester.pumpWidget(const SizedBox());
}
