import 'dart:io';
import 'dart:typed_data';

import 'package:fan/app/app.dart';
import 'package:fan/app/card_sheet.dart';
import 'package:fan/app/export_share.dart';
import 'package:fan/app/language.dart';
import 'package:fan/app/providers.dart';
import 'package:fan/app/screen_light.dart';
import 'package:fan/core/server_clock.dart';
import 'package:fan/core/wallet.dart';
import 'package:fan/screens/seat_painter.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hive_ce/hive.dart';

import '../core/fakes.dart';

const showId = 'cmy1kxije0001ukn4j8cvx0ux';
const demoRoute = 'GET /shows/demo';
const showRoute = 'GET /shows/$showId';
const seatsRoute = 'GET /shows/$showId/seats';
const holdRoute = 'POST /shows/$showId/holds';
const mineRoute = 'GET /holds/mine';
const meRoute = 'GET /queue/$showId/me';
const ticketsRoute = 'GET /tickets/mine';
const payRoute = 'POST /holds/h1/pay';
const confirmedRoute = 'POST /holds/h1/confirmed';

Map<String, Object?> showJson({String onSaleAt = '2000-01-01T00:00:00Z'}) => {
  'id': showId,
  'title': 'Night of Strings',
  'startsAt': '2027-07-02T18:00:00Z',
  'onSaleAt': onSaleAt,
  'kind': 'onsale',
  'venue': {'name': 'Stadthalle'},
  'prices': [
    {'label': 'A', 'cents': 4500},
    {'label': 'B', 'cents': 3000},
  ],
  'holdMs': 480000,
  'payingMs': 540000,
};

/// Seats by label; the id of `C-4-07` is `C-4-07` as well.
Map<String, Object?> seatsJson(int v, [Map<String, String> status = const {}]) {
  final rows = <List<Object>>[];
  for (final (section, count, door) in [
    ('L', 15, 1),
    ('C', 20, 2),
    ('R', 15, 3),
  ]) {
    for (var row = 1; row <= 10; row++) {
      for (var n = 1; n <= count; n++) {
        final label = '$section-$row-${'$n'.padLeft(2, '0')}';
        rows.add([label, label, status[label] ?? 'free', 4500, door]);
      }
    }
  }
  return {'v': v, 'seats': rows};
}

class FakeCardSheet implements CardSheet {
  @override
  bool ready = true;

  final secrets = <String>[];

  /// What the next sheet does: true paid, false closed. Complete it to close the sheet.
  Future<bool> Function() answer = () async => true;

  @override
  Future<bool> pay(String clientSecret) {
    secrets.add(clientSecret);
    return answer();
  }
}

class FakeScreenLight implements ScreenLight {
  final calls = <String>[];

  @override
  Future<void> full() async => calls.add('full');

  @override
  Future<void> restore() async => calls.add('restore');
}

class FakeShare implements ExportShare {
  final files = <File>[];
  final texts = <String>[];

  /// False when the fan closes the sheet without choosing anything.
  bool taken = true;

  @override
  Future<Directory> folder() {
    final folder = Directory.systemTemp.createTempSync('fan-export');
    addTearDown(() => folder.deleteSync(recursive: true));
    return Future.value(folder);
  }

  @override
  Future<bool> share(File file) async {
    files.add(file);
    texts.add(file.readAsStringSync());
    return taken;
  }
}

var _boxes = 0;

class Phone {
  Phone(this.tester) {
    server
      ..on(demoRoute, {'id': showId})
      ..on(showRoute, showJson())
      ..on(seatsRoute, seatsJson(1))
      ..on(ticketsRoute, [])
      ..on('POST /queue/$showId/join', null, status: 202)
      ..on(meRoute, {'state': 'waiting', 'aheadOf': 40, 'etaSec': 120})
      ..fail(mineRoute, 404);
  }

  final WidgetTester tester;
  final server = FakeServer();
  final store = MemoryStore()..values['to_fan'] = 'first';
  final sockets = <FakeLiveSocket>[];
  final handshakes = <Map<String, String>>[];
  final card = FakeCardSheet();
  final light = FakeScreenLight();
  var share = FakeShare();
  late Wallet wallet;
  late LanguageChoice language;
  var _ready = false;

  /// In memory, so no file is touched under the test's fake clock.
  Future<void> prepare() async {
    if (_ready) return;
    _ready = true;
    final n = _boxes++;
    final tickets = await Hive.openBox<String>('wallet$n', bytes: Uint8List(0));
    final settings = await Hive.openBox<String>(
      'settings$n',
      bytes: Uint8List(0),
    );
    wallet = Wallet(tickets);
    language = LanguageChoice(settings);
  }

  Future<void> open({Locale? locale, double textScale = 1}) async {
    await prepare();
    language.value = locale;
    tester.platformDispatcher.textScaleFactorTestValue = textScale;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secretStoreProvider.overrideWithValue(store),
          walletProvider.overrideWithValue(wallet),
          languageProvider.overrideWithValue(language),
          cardSheetProvider.overrideWithValue(card),
          screenLightProvider.overrideWithValue(light),
          exportShareProvider.overrideWithValue(share),
          clockProvider.overrideWithValue(
            ServerClock(tester.binding.clock.now),
          ),
          apiProvider.overrideWith(
            (ref) => server.api(
              clock: ref.watch(clockProvider),
              store: ref.watch(guestStoreProvider),
            ),
          ),
          socketOpenerProvider.overrideWithValue((base, headers) {
            handshakes.add(headers);
            final socket = FakeLiveSocket();
            sockets.add(socket);
            return socket;
          }),
        ],
        child: const FanApp(),
      ),
    );
    await settle();
  }

  // The queue polls for ever and spinners never rest, so pumpAndSettle would hang.
  Future<void> settle() async {
    for (var i = 0; i < 8; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

  Future<void> wait(Duration time) async {
    await tester.pump(time);
    await settle();
  }

  Future<void> tap(Finder finder) async {
    await tester.ensureVisible(finder);
    await tester.pump();
    await tester.tap(finder);
    await settle();
  }

  DateTime inTime(Duration d) => tester.binding.clock.now().add(d);

  /// The API has a hold on these seats for this fan.
  void holding(
    List<String> seats, {
    String status = 'held',
    Duration left = const Duration(minutes: 5),
  }) {
    server.on(mineRoute, {
      'holdId': 'h1',
      'seatIds': seats,
      'status': status,
      'heldUntil': inTime(left).toIso8601String(),
      'payingUntil': inTime(left).toIso8601String(),
    });
  }

  /// `POST /pay` answers, and from then on the hold is in payment.
  void payable({
    String provider = 'stripe',
    String status = 'requires_payment_method',
    List<String> seats = const ['C-1-10'],
  }) {
    server.routes[payRoute] = (_) {
      holding(seats, status: 'paying');
      return reply({
        'clientSecret': 'pi_1_secret_x',
        'provider': provider,
        'status': status,
      });
    };
  }

  /// The order goes through when the API is told the card was confirmed.
  void sells() {
    server.routes[confirmedRoute] = (_) {
      sold();
      return reply(null, status: 202);
    };
  }

  void sold() {
    server
      ..fail(mineRoute, 404)
      ..on(ticketsRoute, [ticketJson('t1')]);
  }

  void admit() => server.on(meRoute, {
    'state': 'admitted',
    'pass': passFor(showId, inTime(const Duration(minutes: 10))),
  });

  Future<void> toSeats() async {
    admit();
    await open();
    await tap(find.text('Join the queue'));
  }

  Future<void> tapSeat(String label) async {
    final hall = tester.renderObject<RenderBox>(find.byKey(const Key('hall')));
    await tester.tapAt(
      hall.localToGlobal(Hall.centreOf(SeatPlace.parse(label))),
    );
    await settle();
  }

  /// Ends the timers that belong to the screens.
  Future<void> close() async {
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 20));
  }
}

void phoneSize(WidgetTester tester, [Size size = const Size(360, 740)]) {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = size;
  addTearDown(tester.view.reset);
}
