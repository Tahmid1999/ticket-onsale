import 'package:fan/core/server_clock.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final phone = DateTime.utc(2026, 12, 24, 10, 3);

  test('is the phone clock until the server has been heard', () {
    expect(ServerClock(() => phone).now(), phone);
  });

  test('corrects a phone that runs fast', () {
    final clock = ServerClock(() => phone);

    clock.observe('Thu, 24 Dec 2026 10:00:00 GMT');

    // The header has whole seconds, so the middle of that second is assumed.
    expect(clock.now(), DateTime.utc(2026, 12, 24, 10, 0, 0, 500));
  });

  test('ignores a missing or unreadable date', () {
    final clock = ServerClock(() => phone);

    clock.observe(null);
    clock.observe('yesterday');

    expect(clock.now(), phone);
  });
}
