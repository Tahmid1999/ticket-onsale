import { createServer, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { setImmediate } from 'node:timers/promises';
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
});
