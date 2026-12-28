import 'package:flutter/services.dart';

abstract interface class FileSaver {
  /// False when the fan closed the window without saving.
  Future<bool> save(String name, String text);
}

/// Android's own "save file" window. A share sheet is no substitute: phones without an
/// app that takes JSON show it empty.
class SystemFileSaver implements FileSaver {
  const SystemFileSaver();

  static const _channel = MethodChannel('com.ticketonsale.fan/files');

  @override
  Future<bool> save(String name, String text) async =>
      await _channel.invokeMethod<bool>('save', {'name': name, 'text': text}) ??
      false;
}
