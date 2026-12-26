import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:hive_ce/hive.dart';

/// The language the fan chose. Null follows the phone.
class LanguageChoice extends ValueNotifier<Locale?> {
  LanguageChoice(this._box) : super(_read(_box));

  static const _key = 'language';

  final Box<String> _box;

  static Locale? _read(Box<String> box) {
    final code = box.get(_key);
    return code == null ? null : Locale(code);
  }

  void choose(Locale? next) {
    unawaited(
      next == null ? _box.delete(_key) : _box.put(_key, next.languageCode),
    );
    value = next;
  }
}
