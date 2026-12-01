/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return -- response bodies are read as loose JSON */
import { createHash } from 'node:crypto';
import { type IncomingMessage, request as httpRequest } from 'node:http';
import type Redis from 'ioredis';
import { REDIS } from '../src/redis';
import { ipHash } from '../src/fans/fans.service';
import { CaptureJob } from '../src/pay/capture.job';
import { FinishService } from '../src/pay/finish.service';
import { RaceService, START_KEY } from '../src/race/race.service';
import { type HoodEvent } from '../src/seats/hood-bus';
import { TEST_ADMIN_PASSWORD } from './env';
import { PayWorld } from './pay-world';

const API = 'http://127.0.0.1:4130';
const FRAME_HOSTS =
  'frame-ancestors https://tahmidalavi.com https://tahmidalavi.netlify.app https://v2--tahmidalavi.netlify.app http://localhost:3530';

type Json = any;

const get = (path: string) => fetch(`${API}${path}`);
const getJson = async (path: string) => (await get(path)).json();
const login = (password: string) =>
  fetch(`${API}/ops/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password }),
  });

// Every string and every key anywhere in a JSON value.
function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      out.push(k);
      strings(x, out);
    }
  return out;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('ops view and hood stream', () => {
  const w = new PayWorld();
  let showId: string;
  let fanIds: string[];
  let fanNames: string[];

  beforeAll(async () => {
    await w.start();
    const { show, byLabel } = await w.show();
    showId = show.id;
    // One finished sale and one hold still paying, so every table has rows.
    const f1 = await w.fan();
    const f2 = await w.fan();
    fanIds = [f1.id, f2.id];
    fanNames = [f1.displayName, f2.displayName];
    const h1 = await w.take(f1, showId, [byLabel('C-1-01').id]);
    await w.pay(f1, h1);
    await w.authorize(h1);
    await w.tick();
    await w.get(FinishService).finish(h1);
    const order = await w.db.order.findUniqueOrThrow({ where: { holdId: h1 } });
    await w.get(CaptureJob).run(order.id);
    const h2 = await w.take(f2, showId, [byLabel('C-1-02').id]);
    await w.pay(f2, h2);
    await w.db.fan.update({
      where: { id: f1.id },
      data: { ipHash: ipHash('9.9.9.9') },
    });
  });
  afterAll(() => w.stop());
  beforeEach(async () => {
    const keys = await w.redis.keys('lim:*');
    if (keys.length) await w.redis.del(...keys);
    // The endpoints cache for a couple of seconds; each test starts from a cold cache.
    const cached = await w.redis.keys('ops:cache:*');
    if (cached.length) await w.redis.del(...cached);
  });

  it('lists shows with seat counts without a login', async () => {
    const res = await get('/ops/shows');
    expect(res.status).toBe(200);
    const rows = (await res.json()) as Json[];
    expect(rows.find((r) => r.id === showId)).toMatchObject({
      workspace: 'w',
      mode: 'real',
      kind: 'onsale',
      seats: { free: 498, held: 0, paying: 1, sold: 1 },
    });
  });

  it('gives the sales numbers for a show, with the stripe fee from the ledger', async () => {
    const s = await getJson(`/ops/shows/${showId}/sales`);
    expect(s).toMatchObject({
      sold: 1,
      held: 0,
      paying: 1,
      free: 498,
      grossCents: 5800,
      vatCents: 379,
      platformFeeCents: 232,
      stripeFeeCents: Math.round(5800 * 0.015) + 25,
    });
    expect(s.orders).toHaveLength(1);
    expect(s.orders[0]).toMatchObject({
      fan: fanNames[0],
      totalCents: 5800,
      payment: 'captured',
      isSimulated: true,
      seats: ['C-1-01'],
    });
    expect((await get('/ops/shows/nope/sales')).status).toBe(404);
  });

  it('lists the active holds, filtered by show', async () => {
    const mine = await getJson(`/ops/holds?show=${showId}`);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      fan: fanNames[1],
      status: 'paying',
      seats: ['C-1-02'],
      show: showId,
    });
    expect(await getJson('/ops/holds')).not.toHaveLength(0);
    expect(await getJson('/ops/holds?show=other')).toEqual([]);
  });

  it('lists webhooks with results and the duplicate count', async () => {
    await w.redis.set('webhook:duplicates', 3);
    const body = await getJson('/ops/webhooks');
    expect(body.duplicates).toBe(3);
    expect(body.events.length).toBeGreaterThan(0);
    expect(body.events.length).toBeLessThanOrEqual(200);
    expect(Object.keys(body.events[0] as object).sort()).toEqual(
      ['id', 'processedAt', 'receivedAt', 'result', 'source', 'type'].sort(),
    );
  });

  it('shows webhook ids as short hashes, never the provider event id', async () => {
    const body = await getJson('/ops/webhooks');
    const real = await w.db.stripeEvent.findMany();
    expect(real.some((e) => e.id.startsWith('evt_stub_pi_stub_'))).toBe(true);
    for (const e of body.events) expect(e.id).toMatch(/^[0-9a-f]{8}$/);
    expect(body.events).toHaveLength(real.length);
  });

  it('answers from a short cache, so polling does not reach the database', async () => {
    await w.redis.set('webhook:duplicates', 7);
    expect((await getJson('/ops/webhooks')).duplicates).toBe(7);
    await w.redis.set('webhook:duplicates', 8);
    expect((await getJson('/ops/webhooks')).duplicates).toBe(7);
    expect(await w.redis.pttl('ops:cache:webhooks')).toBeLessThanOrEqual(2000);
    await w.redis.del('ops:cache:webhooks');
    expect((await getJson('/ops/webhooks')).duplicates).toBe(8);
    // A 404 is not cached.
    expect((await get('/ops/shows/nope/sales')).status).toBe(404);
    expect(await w.redis.exists('ops:cache:sales:nope')).toBe(0);
  });

  it('lists ledger transactions with sim flags and balances', async () => {
    const body = await getJson('/ops/ledger');
    expect(body.transactions).toHaveLength(1);
    const lines = body.transactions[0].lines as Json[];
    expect(lines.reduce((n, l) => n + l.amountCents, 0)).toBe(0);
    expect(lines.every((l) => l.sim === true)).toBe(true);
    expect(lines.map((l) => l.account).sort()).toEqual([
      'organizer_payable',
      'platform_fees',
      'sim_psp_balance',
      'stripe_fees',
    ]);
    expect(body.balances).toMatchObject({ stripe_balance: 0 });
    expect(body.balances.sim_psp_balance).toBeGreaterThan(0);
  });

  it('lists race history with counters', async () => {
    const { show: naive } = await w.show('naive', { kind: 'race' });
    const { show: real } = await w.show('real', { kind: 'race' });
    const body = (await getJson('/ops/races')) as Json[];
    const pair = body.find((r) => r.real.showId === real.id)!;
    expect(pair.real).toMatchObject(
      await w.api.get(RaceService).counters(real.id),
    );
    expect(pair.naive.showId).toBe(naive.id);
  });

  it('never returns a fan id or an ip hash anywhere', async () => {
    // Fixture fans carry the placeholder hash 'x', which would match any string.
    const hashes = (await w.db.fan.findMany())
      .map((f) => f.ipHash)
      .filter((h) => h.length === 64);
    expect(hashes).toContain(ipHash('9.9.9.9'));
    // A stub intent id gives away its client secret (`<id>_secret_stub`), and the stub
    // charge id is cut from the intent id, so neither may be derivable from any response.
    const intents = await w.db.stubIntent.findMany();
    expect(intents.length).toBeGreaterThan(0);
    const holds = await w.db.hold.findMany();
    // The intent id used to be a plain hash of the hold id, which the holds table shows.
    const oldFormula = (holdId: string) =>
      `pi_stub_${createHash('sha256').update(`pi:hold:${holdId}`).digest('hex').slice(0, 24)}`;
    const paid = holds.filter((h) => h.paymentIntentId);
    expect(paid.length).toBeGreaterThan(0);
    for (const h of paid) expect(h.paymentIntentId).not.toBe(oldFormula(h.id));
    const forbidden = [
      ...fanIds,
      ...holds.flatMap((h) => [h.id, oldFormula(h.id)]),
      ...hashes,
      ...intents.flatMap((i) => [i.id, i.id.slice(8), i.chargeId ?? i.id]),
      ...holds.map((h) => h.paymentIntentId ?? 'none'),
    ];
    for (const path of [
      '/ops/shows',
      `/ops/shows/${showId}/sales`,
      '/ops/holds',
      '/ops/webhooks',
      '/ops/ledger',
      '/ops/races',
    ]) {
      const found = strings(await getJson(path)).filter(
        (s) => s.includes('_secret_') || forbidden.some((f) => s.includes(f)),
      );
      expect({ path, found }).toEqual({ path, found: [] });
    }
    // Everything the hood published while this world ran.
    const hood = strings(w.hood).filter(
      (s) => s.includes('_secret_') || forbidden.some((f) => s.includes(f)),
    );
    expect(w.hood.length).toBeGreaterThan(0);
    expect(hood).toEqual([]);
  });

  it('shows holds under a short hash, not the hold id', async () => {
    const [h] = (await getJson(`/ops/holds?show=${showId}`)) as Json[];
    const real = await w.db.hold.findFirstOrThrow({
      where: { status: 'paying', showId },
    });
    expect(h.id).toMatch(/^[0-9a-f]{8}$/);
    expect(h.id).not.toBe(real.id);
  });

  it('rejects a repeated show parameter', async () => {
    expect((await get(`/ops/holds?show=a&show=b`)).status).toBe(400);
  });

  it('still answers when Redis fails the cache', async () => {
    const redis = w.api.get<Redis>(REDIS);
    const spy = jest.spyOn(redis, 'get').mockRejectedValue(new Error('down'));
    try {
      expect((await get('/ops/shows')).status).toBe(200);
      expect((await get('/ops/shows')).status).toBe(200);
    } finally {
      spy.mockRestore();
    }
  });

  it('sends the frame-ancestors list on ops and hood, none on the rest', async () => {
    const csp = async (p: string) =>
      (await get(p)).headers.get('content-security-policy');
    expect(await csp('/ops/shows')).toBe(FRAME_HOSTS);
    expect(await csp('/health')).toBe("frame-ancestors 'none'");
    expect(await csp('/shows/x')).toBe("frame-ancestors 'none'");
  });

  it('refuses race reset without the admin cookie', async () => {
    const res = await fetch(`${API}/ops/race/reset`, { method: 'POST' });
    expect(res.status).toBe(401);
    const forged = await fetch(`${API}/ops/race/reset`, {
      method: 'POST',
      headers: { cookie: 'to_admin=1' },
    });
    expect(forged.status).toBe(401);
  });

  it('logs in with the password, then resets a stuck race', async () => {
    expect((await login('wrong')).status).toBe(401);
    const ok = await login(TEST_ADMIN_PASSWORD);
    expect(ok.status).toBe(201);
    const cookie = ok.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^to_admin=s%3A/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Max-Age=7200/i);
    const jar = cookie.split(';')[0];

    const me = await fetch(`${API}/ops/me`, { headers: { cookie: jar } });
    expect(await me.json()).toEqual({ admin: true });
    expect(await getJson('/ops/me')).toEqual({ admin: false });

    await w.redis.set(START_KEY, '1');
    await w.redis.set('race:current', '{}');
    await w.redis.set('race:view', '{}');
    await w.redis.set('race:bots:abc', 5);
    const shows = await w.db.show.count();
    const res = await fetch(`${API}/ops/race/reset`, {
      method: 'POST',
      headers: { cookie: jar },
    });
    expect(res.status).toBe(201);
    expect(await w.redis.keys('race:*')).toEqual([]);
    expect(await w.db.show.count()).toBe(shows);
  });

  it('marks the admin cookie Secure in production only', async () => {
    expect(
      (await login(TEST_ADMIN_PASSWORD)).headers.get('set-cookie'),
    ).not.toMatch(/Secure/);
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const ok = await login(TEST_ADMIN_PASSWORD);
      expect(ok.headers.get('set-cookie')).toMatch(/Secure/);
    } finally {
      process.env.NODE_ENV = env;
    }
  });

  it('refuses an admin cookie issued over two hours ago, whatever the browser kept', async () => {
    const ok = await login(TEST_ADMIN_PASSWORD);
    const jar = ok.headers.get('set-cookie')!.split(';')[0];
    const me = async () =>
      await (await fetch(`${API}/ops/me`, { headers: { cookie: jar } })).json();
    expect(await me()).toEqual({ admin: true });
    w.clock.advance(2 * 3_600_000 + 1000);
    try {
      expect(await me()).toEqual({ admin: false });
      const reset = await fetch(`${API}/ops/race/reset`, {
        method: 'POST',
        headers: { cookie: jar },
      });
      expect(reset.status).toBe(401);
    } finally {
      w.clock.advance(-(2 * 3_600_000 + 1000));
    }
  });

  it('allows 5 login tries an hour per IP, the 6th is 429', async () => {
    for (let i = 0; i < 5; i++) expect((await login('nope')).status).toBe(401);
    expect((await login('nope')).status).toBe(429);
    expect((await login(TEST_ADMIN_PASSWORD)).status).toBe(429);
  });

  describe('GET /hood/stream', () => {
    function open() {
      const events: HoodEvent[] = [];
      const raw: string[] = [];
      let headers: Record<string, unknown> = {};
      let res: IncomingMessage;
      const ready = new Promise<void>((resolve) => {
        httpRequest(`${API}/hood/stream`, (r) => {
          res = r;
          headers = r.headers;
          let buf = '';
          r.on('data', (c: Buffer) => {
            buf += c.toString();
            const parts = buf.split('\n\n');
            buf = parts.pop()!;
            for (const p of parts) {
              raw.push(p);
              if (p.startsWith('data: '))
                events.push(JSON.parse(p.slice(6)) as HoodEvent);
              if (p.startsWith(': ready')) resolve();
            }
          });
        }).end();
      });
      return {
        ready,
        events,
        raw,
        headers: () => headers,
        close: () => res.destroy(),
      };
    }

    it('sends hold.taken within a second of the hold, with the right headers', async () => {
      const s = open();
      await s.ready;
      expect(s.headers()).toMatchObject({
        'content-type': expect.stringContaining('text/event-stream') as string,
        'cache-control': 'no-cache',
        'x-accel-buffering': 'no',
        'content-security-policy': FRAME_HOSTS,
      });
      const f = await w.fan();
      const { show, byLabel } = await w.show();
      const t0 = Date.now();
      await w.take(f, show.id, [byLabel('R-10-01').id]);
      while (!s.events.some((e) => e.kind === 'hold.taken')) await wait(10);
      expect(Date.now() - t0).toBeLessThan(1000);
      expect(s.events.find((e) => e.kind === 'hold.taken')).toMatchObject({
        show: show.id,
        detail: { fan: f.displayName, seats: 1, provider: 'stub' },
      });
      expect(s.raw.join('\n')).not.toContain(f.id);
      s.close();
    });

    it('drops fields outside the allowlist', async () => {
      const s = open();
      await s.ready;
      await w.redis.publish(
        'hood',
        JSON.stringify({
          at: 'now',
          kind: 'hold.taken',
          show: 's1',
          secret: 'x',
          detail: {
            fan: 'Guest 1',
            fanId: 'cuid123',
            ipHash: 'abc',
            seats: 2,
            nested: { a: 1 },
          },
        }),
      );
      while (!s.events.length) await wait(10);
      expect(s.events[0]).toEqual({
        at: 'now',
        kind: 'hold.taken',
        show: 's1',
        detail: { fan: 'Guest 1', seats: 2 },
      });
      s.close();
    });

    it('fans one Redis subscription out to every client', async () => {
      const subs = async () =>
        Number((await w.redis.pubsub('NUMSUB', 'hood')).at(1));
      const before = await subs();
      const clients = [open(), open(), open()];
      await Promise.all(clients.map((c) => c.ready));
      // Two API-side subscribers at most: this test's own recorder and the shared one.
      expect(await subs()).toBeLessThanOrEqual(before + 1);
      const seen = clients.map((c) => c.events.length);
      await w.redis.publish(
        'hood',
        JSON.stringify({ at: 'a', kind: 'k', detail: {} }),
      );
      await w.until(() =>
        Promise.resolve(clients.every((c, i) => c.events.length > seen[i])),
      );
      clients.forEach((c) => c.close());
    });
  });
});
