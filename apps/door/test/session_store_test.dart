import 'dart:io';

import 'package:door/data/session_store.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hive_ce/hive.dart';

import 'fakes.dart';

void main() {
  late Directory dir;

  setUp(() async {
    dir = await Directory.systemTemp.createTemp('door_session');
    Hive.init(dir.path);
  });

  tearDown(() async {
    await Hive.close();
    await dir.delete(recursive: true);
  });

  test('keeps token, device and manifest across a restart', () async {
    var store = await HiveSessionStore.open();
    expect(store.read(), isNull);
    await store.save(
      Session(token: 'token-a', deviceId: 'dev-1', manifest: sampleManifest()),
    );
    await Hive.close();

    store = await HiveSessionStore.open();
    final session = store.read()!;
    expect(session.token, 'token-a');
    expect(session.deviceId, 'dev-1');
    expect(session.manifest.door, 2);
    expect(session.manifest.revoked, {'t-3'});
  });

  test('forgets everything on clear', () async {
    final store = await HiveSessionStore.open();
    await store.save(
      Session(token: 'token-a', deviceId: 'dev-1', manifest: sampleManifest()),
    );
    await store.clear();
    expect(store.read(), isNull);
  });
}
