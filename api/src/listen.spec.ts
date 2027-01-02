import { once } from 'node:events';
import { createServer, get, type Server, type ServerResponse } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { setImmediate } from 'node:timers/promises';
import { promisify } from 'node:util';
import { listen } from './listen';

// Only Linux spreads the connections of one port over several sockets.
const onLinux = process.platform === 'linux' ? describe : describe.skip;

onLinux('listen', () => {
  let http: Server;
  let port: number;

  beforeEach(async () => {
    http = createServer();
    await listen(http, 0);
    port = (http.address() as AddressInfo).port;
  });
  afterEach(() => void http.close());

  it('lets in several waiting connections on every turn of the loop', async () => {
    let inside = 0;
    http.on('connection', () => inside++);
    const fans = Array.from({ length: 200 }, () => connect(port, '127.0.0.1'));

    let turns = 0;
    for (; inside < fans.length && turns < 1000; turns++) await setImmediate();
    for (const fan of fans) fan.destroy();

    expect(turns).toBeLessThan(100);
  });

  it('is closed once every answer is out, whichever socket the fan came in through', async () => {
    // The HTTP server counts the connections of its own socket only.
    const own = promisify(http.getConnections.bind(http));
    const waiting: ServerResponse[] = [];
    let last: ServerResponse | undefined;
    for (let i = 0; i < 64; i++) {
      const before = await own();
      get({ port, host: '127.0.0.1', agent: false }, (res) => res.resume());
      const [, res] = (await once(http, 'request')) as [
        unknown,
        ServerResponse,
      ];
      if (!last && (await own()) === before) last = res;
      else waiting.push(res);
    }

    let closed = false;
    const closing = promisify(http.close.bind(http))().then(
      () => (closed = true),
    );
    const late = once(connect(port, '127.0.0.1'), 'connect');
    await expect(late).rejects.toThrow('ECONNREFUSED');
    for (const res of waiting) res.end();
    for (let i = 0; (await own()) && i < 1000; i++) await setImmediate();
    const closedEarly = closed;
    last?.end();
    await closing;

    expect(closedEarly).toBe(false);
  });
});
