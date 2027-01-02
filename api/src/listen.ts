import { once } from 'node:events';
import type { Server } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';

// Node takes in one waiting connection per listening socket each time it goes round its loop.
// In a rush that can be fewer than 30 a second. The line fills up, and fans are turned away.
// So on Linux the API opens 8 sockets on its port, and the kernel spreads the connections.
const SOCKETS = process.platform === 'linux' ? 8 : 1;

export async function listen(http: Server, port: number) {
  const reusePort = SOCKETS > 1;
  await once(http.listen({ port, reusePort }), 'listening');
  const address = http.address() as AddressInfo;

  // The HTTP server handles every connection, but it only closes and waits for its own socket.
  const closers: ((done: () => void) => unknown)[] = [http.close.bind(http)];
  for (let i = 1; i < SOCKETS; i++) {
    // The options an HTTP server gives its own socket.
    const door = createServer({ allowHalfOpen: true, noDelay: true });
    door.on('connection', (socket) => http.emit('connection', socket));
    await once(door.listen({ port: address.port, reusePort }), 'listening');
    closers.push(door.close.bind(door));
  }
  http.close = (done) => {
    const closed = closers.map(
      (close) => new Promise<void>((resolve) => close(resolve)),
    );
    void Promise.all(closed).then(() => done?.());
    return http;
  };
}
