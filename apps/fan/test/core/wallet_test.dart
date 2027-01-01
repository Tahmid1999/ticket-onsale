import 'dart:io';

import 'package:fan/core/api.dart';
import 'package:fan/core/models.dart';
import 'package:fan/core/wallet.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hive_ce/hive_ce.dart';

import 'fakes.dart';

const route = 'GET /tickets/mine';
const ticket = Ticket(id: 't1', label: 'C-1-07', door: 2, qr: 't1.sig');

void main() {
  late Directory dir;
  late Box<String> box;
  late Wallet wallet;
  late FakeServer server;
  late Api api;

  setUp(() async {
    dir = await Directory.systemTemp.createTemp('wallet');
    Hive.init(dir.path);
    box = await Hive.openBox<String>('wallet');
    wallet = Wallet(box);
    server = FakeServer();
    api = server.api();
    await wallet.save('show', 'fan-1', [
      ticket,
    ], show: WalletShow('Night', 'Theatre', DateTime.utc(2026, 12, 24, 20)));
  });

  tearDown(() async {
    await Hive.close();
    await dir.delete(recursive: true);
  });

  test('reads tickets back from disk', () async {
    await box.close();
    final again = Wallet(await Hive.openBox<String>('wallet'));

    final entry = again.entries.single;
    expect(entry.tickets.single.qr, 't1.sig');
    expect(entry.show!.venueName, 'Theatre');
    expect(entry.show!.startsAt, DateTime.utc(2026, 12, 24, 20));
  });

  test('a good refresh replaces the list and keeps the show', () async {
    server.on(route, [ticketJson('t2')]);

    expect(await wallet.refresh(api, 'show'), isTrue);

    expect(wallet.entry('show')!.tickets.single.id, 't2');
    expect(wallet.entry('show')!.show!.title, 'Night');
  });

  test('a refunded ticket goes away', () async {
    server.on(route, []);

    await wallet.refresh(api, 'show');

    expect(wallet.entries, isEmpty);
  });

  test('a failed refresh never clears it', () async {
    server.offline = true;
    expect(await wallet.refresh(api, 'show'), isFalse);
    server.offline = false;
    server.fail(route, 500);
    expect(await wallet.refresh(api, 'show'), isFalse);

    expect(wallet.entry('show')!.tickets.single.id, 't1');
  });

  test('an empty answer for a different guest clears nothing', () async {
    server.on('POST /fans/me', {'id': 'fan-2', 'displayName': 'Guest 0002'});
    server.on(route, []);

    await wallet.refresh(api, 'show');

    expect(wallet.entry('show')!.tickets.single.id, 't1');
  });

  test('keeps tickets of a guest that expired during the refresh', () async {
    var guests = 0;
    server.routes['POST /fans/me'] = (_) =>
        reply({'id': 'fan-${++guests}', 'displayName': 'Guest'});
    var asked = 0;
    server.routes[route] = (_) =>
        asked++ == 0 ? reply({}, status: 401) : reply([]);

    await wallet.refresh(api, 'show');

    expect(wallet.entry('show')!.tickets.single.id, 't1');
  });

  test('is emptied when the fan deletes their data', () async {
    await wallet.clear();

    expect(wallet.entries, isEmpty);
  });
}
