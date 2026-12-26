import 'package:fan/core/session.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';

const setCookie =
    'to_fan=s%3Aabc.sig; Max-Age=86400; Path=/; '
    'Expires=Fri, 25 Dec 2026 10:00:00 GMT; HttpOnly; Secure; SameSite=Lax';

void main() {
  late MemoryStore store;

  setUp(() => store = MemoryStore());

  test('sends nothing before the API has set a cookie', () async {
    expect(await Session(store).headers(), isEmpty);
  });

  test('keeps the cookie across app starts', () async {
    await Session(store).absorb({'set-cookie': setCookie});

    expect(await Session(store).headers(), {'cookie': 'to_fan=s%3Aabc.sig'});
  });

  test('a new cookie replaces the old one', () async {
    final session = Session(store);
    await session.absorb({'set-cookie': setCookie});
    await session.absorb({'set-cookie': 'other=1; Path=/,to_fan=next; Path=/'});

    expect(await session.headers(), {'cookie': 'to_fan=next'});
  });

  test('keeps the cookie when a response sets none', () async {
    final session = Session(store);
    await session.absorb({'set-cookie': setCookie});
    await session.absorb({'content-type': 'application/json'});

    expect(await session.headers(), {'cookie': 'to_fan=s%3Aabc.sig'});
  });

  test('forgets the cookie when the API clears it', () async {
    final session = Session(store);
    await session.absorb({'set-cookie': setCookie});
    await session.absorb({
      'set-cookie': 'to_fan=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    });

    expect(await session.headers(), isEmpty);
    expect(store.values, isEmpty);
  });
}
