import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import '../core/fakes.dart';
import 'fakes.dart';

// Pictures of every screen to look at:
//   flutter test test/screens/shots_test.dart --dart-define=SHOTS=<folder>
const _folder = String.fromEnvironment('SHOTS');

Future<void> _loadFonts() async {
  final fonts =
      '${Platform.environment['FLUTTER_ROOT']}/bin/cache/artifacts/material_fonts';
  Future<void> load(String family, List<String> files) {
    final loader = FontLoader(family);
    for (final file in files) {
      final bytes = File('$fonts/$file').readAsBytesSync();
      loader.addFont(Future.value(ByteData.sublistView(bytes)));
    }
    return loader.load();
  }

  await load('Roboto', [
    'Roboto-Regular.ttf',
    'Roboto-Medium.ttf',
    'Roboto-Bold.ttf',
  ]);
  await load('MaterialIcons', ['MaterialIcons-Regular.otf']);
}

Future<void> _shot(WidgetTester tester, String name) async {
  final view = tester.binding.renderViews.single;
  await tester.runAsync(() async {
    // ignore: invalid_use_of_protected_member
    final layer = view.layer! as OffsetLayer;
    final image = await layer.toImage(Offset.zero & view.size);
    final png = await image.toByteData(format: ui.ImageByteFormat.png);
    File('$_folder/$name.png')
      ..createSync(recursive: true)
      ..writeAsBytesSync(png!.buffer.asUint8List());
    image.dispose();
  });
}

void main() {
  const variants = {
    'light': (Brightness.light, 1.0, Locale('en')),
    'dark': (Brightness.dark, 1.0, Locale('en')),
    'large': (Brightness.light, 2.0, Locale('en')),
    'de': (Brightness.light, 1.0, Locale('de')),
  };
  for (final MapEntry(key: name, value: (brightness, scale, locale))
      in variants.entries) {
    testWidgets('shots $name', skip: _folder.isEmpty, (tester) async {
      await tester.runAsync(_loadFonts);
      phoneSize(tester);
      tester.platformDispatcher.platformBrightnessTestValue = brightness;
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
      final german = locale.languageCode == 'de';
      final phone = Phone(tester);
      await phone.open(locale: locale, textScale: scale);
      await _shot(tester, '$name-1-show');

      await phone.tap(find.text(german ? 'Anstellen' : 'Join the queue'));
      await _shot(tester, '$name-2-queue');

      phone.admit();
      await tester.pump(const Duration(seconds: 3));
      await phone.settle();
      await _shot(tester, '$name-3-map');
      await phone.tapSeat('C-1-10');
      await phone.tapSeat('C-2-09');
      await _shot(tester, '$name-4-picked');

      await phone.tap(find.text(german ? 'Liste' : 'List'));
      await _shot(tester, '$name-5-list');
      await phone.close();
    });

    testWidgets('shots buying $name', skip: _folder.isEmpty, (tester) async {
      await tester.runAsync(_loadFonts);
      phoneSize(tester);
      tester.platformDispatcher.platformBrightnessTestValue = brightness;
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
      final german = locale.languageCode == 'de';
      final phone = Phone(tester)
        ..holding(['C-1-10', 'C-1-11'])
        ..payable(seats: ['C-1-10', 'C-1-11']);
      await phone.open(locale: locale, textScale: scale);
      await phone.tap(find.text(german ? 'Deine Plätze' : 'Your seats'));
      await _shot(tester, '$name-6-basket');
      await phone.tap(find.textContaining(german ? 'bezahlen' : 'incl. VAT'));
      await _shot(tester, '$name-7-pay');
      await phone.close();

      phone.server
        ..fail(mineRoute, 404)
        ..on(ticketsRoute, [ticketJson('t1'), ticketJson('t2')]);
      await phone.open(locale: locale, textScale: scale);
      await _shot(tester, '$name-8-ready');
      await phone.tap(
        find.byTooltip(german ? 'Deine Tickets' : 'Your tickets'),
      );
      await _shot(tester, '$name-9-wallet');
      await phone.tap(find.byIcon(Icons.qr_code_2).first);
      await _shot(tester, '$name-10-ticket');
      await phone.tap(find.byType(BackButton));
      await phone.tap(find.byType(BackButton));
      await phone.tap(find.byTooltip(german ? 'Einstellungen' : 'Settings'));
      await _shot(tester, '$name-11-settings');
      await phone.close();
    });
  }
}
