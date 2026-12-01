import { createServer, type IncomingMessage, type Server } from 'node:http';
import type Redis from 'ioredis';
import { BotsJob } from './bots.job';

type Me = { status: number; body?: Record<string, unknown> };

// Stands in for Caddy plus the API: Caddy adds its own `lb` cookie to the first answer,
// and every later call without both cookies is refused the way a lost fan session is.
function fakeApi(me: () => Me) {
  const meAt: number[] = [];
  const server = createServer((req: IncomingMessage, res) => {
    const jar = req.headers.cookie ?? '';
    const cookies: string[] = [];
    if (!jar.includes('lb=')) cookies.push('lb=replica-2; Path=/');
    const send = (status: number, body: unknown = {}) => {
      if (cookies.length) res.setHeader('set-cookie', cookies);
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const path = req.url!;
    if (path === '/fans/me') {
      cookies.push('to_fan=s%3Afan1.sig; Path=/; HttpOnly');
      return send(201, { displayName: 'Guest 1' });
    }
    if (!jar.includes('lb=') || !jar.includes('to_fan=')) return send(401);
    if (path.endsWith('/join')) return send(201, { position: 1 });
    if (path.endsWith('/me')) {
      meAt.push(Date.now());
      const r = me();
      return send(r.status, r.body);
    }
    if (path.endsWith('/seats')) {
      return send(200, { seats: [['s1', 'C-1-01', 'free', 5800, 0]] });
    }
    if (path.endsWith('/holds')) return send(201, { holdId: 'h1' });
    if (path.endsWith('/pay')) {
      return send(201, { clientSecret: 'pi_1_secret_stub' });
    }
    if (path.endsWith('/authorize')) return send(200);
    send(404);
  });
  return { server, meAt };
}

describe('bots', () => {
  let server: Server | undefined;
  const bots = new BotsJob({} as Redis);

  async function listen(s: Server) {
    server = s;
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const { port } = s.address() as { port: number };
    process.env.PUBLIC_API_URL = `http://127.0.0.1:${port}`;
  }

  afterEach(async () => {
    await new Promise((r) => server?.close(r));
  });

  const swarm = (deadlineMs: number) =>
    bots.swarm(
      { showId: 'show1', store: 'real', count: 1 },
      Date.now() + deadlineMs,
      () => Promise.resolve(),
    );

  it('keeps every cookie it is given and finishes behind the load balancer', async () => {
    const api = fakeApi(() => ({
      status: 200,
      body: { state: 'admitted', pass: 'p' },
    }));
    await listen(api.server);
    expect(await swarm(10_000)).toMatchObject({ paid: 1, failed: 0 });
  });

  it('waits at least two seconds between queue polls', async () => {
    let calls = 0;
    const api = fakeApi(() =>
      calls++
        ? { status: 200, body: { state: 'admitted', pass: 'p' } }
        : { status: 200, body: { state: 'waiting', etaSec: 0 } },
    );
    await listen(api.server);
    expect(await swarm(10_000)).toMatchObject({ paid: 1 });
    expect(api.meAt[1] - api.meAt[0]).toBeGreaterThanOrEqual(2000);
  });

  it('gives up by its deadline on a show that never admits it', async () => {
    const api = fakeApi(() => ({
      status: 200,
      body: { state: 'waiting', etaSec: 1 },
    }));
    await listen(api.server);
    const started = Date.now();
    expect(await swarm(3000)).toMatchObject({ paid: 0, timed_out: 1 });
    expect(Date.now() - started).toBeLessThan(4000);
  });

  it('stops when the queue no longer knows it', async () => {
    const api = fakeApi(() => ({ status: 404 }));
    await listen(api.server);
    expect(await swarm(10_000)).toMatchObject({ turned_away: 1 });
    expect(api.meAt).toHaveLength(1);
  });
});
