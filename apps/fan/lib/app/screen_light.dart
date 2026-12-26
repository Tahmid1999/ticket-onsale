import 'package:flutter/services.dart';
import 'package:screen_brightness/screen_brightness.dart';

/// Brightness of this app's window, so a scanner can read a dim phone.
abstract interface class ScreenLight {
  Future<void> full();
  Future<void> restore();
}

class AppScreenLight implements ScreenLight {
  const AppScreenLight();

  @override
  Future<void> full() =>
      _try(() => ScreenBrightness.instance.setApplicationScreenBrightness(1));

  // Gives the window back to the phone's own setting.
  @override
  Future<void> restore() =>
      _try(() => ScreenBrightness.instance.resetApplicationScreenBrightness());

  Future<void> _try(Future<void> Function() change) async {
    try {
      await change();
    } on PlatformException {
      // The ticket still shows, only dimmer.
    } on MissingPluginException {
      // The same.
    }
  }
}
