import 'dart:io';

/// Time as the server sees it. Hold and pass deadlines are server times, and a phone
/// clock can be minutes out.
class ServerClock {
  ServerClock([this._phone = DateTime.now]);

  final DateTime Function() _phone;
  Duration _offset = Duration.zero;

  DateTime now() => _phone().add(_offset);

  void observe(String? dateHeader) {
    if (dateHeader == null) return;
    try {
      // Whole seconds only, so assume the middle of that second.
      final server = HttpDate.parse(
        dateHeader,
      ).add(const Duration(milliseconds: 500));
      _offset = server.difference(_phone());
    } on HttpException {
      return;
    }
  }
}
