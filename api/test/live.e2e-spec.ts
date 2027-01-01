import { createHmac } from 'node:crypto';
import {
  INestApplication,
  INestApplicationContext,
  Logger,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { io, type Socket } from 'socket.io-client';
import { FixedClock } from '../src/clock';
import { DiffJob } from '../src/live/diff.job';
import {
  applyDiff,
  type SeatState,
  type SeatsMsg,
} from '../src/live/apply-diff';
import { AdmissionService } from '../src/queue/admission.service';
import { QueueService } from '../src/queue/queue.service';
import { REDIS } from '../src/redis';
import { ShowsService } from '../src/shows/shows.service';
import { bootApi, bootWorker, flushRedis, resetDb } from './helpers';

const PORTS = [4130, 4131];

interface Got {
  seats: SeatsMsg[];
  queue: { position: number; etaSec: number }[];
  admitted: { pass: string }[];
}

describe('live seat map and queue', () => {
  let apps: INestApplication[];
  let worker: INestApplicationContext;
  let db: PrismaClient;
  let redis: Redis;
  let clock: FixedClock;
  let workspaceId: string;
  let venueId: string;
  let showId: string;
  let seatIds: string[];
  let sockets: Socket[];
  let n = 0;

  beforeAll(async () => {
    await resetDb();
    db = new PrismaClient();
    redis = new Redis(process.env.REDIS_URL!);
    clock = new FixedClock();
    apps = [
      await bootApi({ clock, port: PORTS[0] }),
      await bootApi({ clock, port: PORTS[1] }),
    ];
    worker = await bootWorker(clock);
    workspaceId = (
      await db.workspace.create({
        data: { slug: 'w', name: 'W', isSeeded: true },
      })
    ).id;
    venueId = (
      await db.venue.create({
        data: { workspaceId, template: 'theatre500', name: 'Hall' },
      })
    ).id;
  }, 30_000);

  beforeEach(async () => {
    await flushRedis();
    sockets = [];
    showId = (
      await apps[0].get(ShowsService).createShow({
        workspaceId,
        venueId,
        title: 'Evening',
        startsAt: new Date('2026-12-20T19:00:00Z'),
        onSaleAt: new Date('2026-12-01T10:00:00Z'),
        mode: 'real',
        kind: 'onsale',
      })
    ).id;
    seatIds = (
      await db.seat.findMany({ where: { showId }, orderBy: { label: 'asc' } })
    ).map((s) => s.id);
  });

  afterEach(() => {
    for (const s of sockets) s.close();
  });

  afterAll(async () => {
    await Promise.all(apps.map((a) => a.close()));
    await worker.close();
    await db.$disconnect();
    await redis.quit();
  });

  async function fan() {
    const f = await db.fan.create({
      data: { displayName: `Guest ${1000 + n++}`, ipHash: 'x', isBot: false },
    });
    const sig = createHmac('sha256', process.env.COOKIE_SECRET!)
      .update(f.id)
      .digest('base64')
      .replace(/=+$/, '');
    return {
      id: f.id,
      cookie: `to_fan=${encodeURIComponent(`s:${f.id}.${sig}`)}`,
      pass: apps[0].get(AdmissionService).sign(f.id, showId),
    };
  }
  type Fan = Awaited<ReturnType<typeof fan>>;

  const hold = (f: Fan, ids: string[], replica = 0) =>
    fetch(`http://127.0.0.1:${PORTS[replica]}/shows/${showId}/holds`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: f.cookie,
        'x-admission': f.pass,
      },
      body: JSON.stringify({ seatIds: ids }),
    });

  // Records every message by event so tests can count what arrived, not just the first.
  async function connect(replica: number, f?: Fan, watch = showId) {
    const socket = io(`http://127.0.0.1:${PORTS[replica]}/live`, {
      transports: ['websocket'],
      extraHeaders: f ? { cookie: f.cookie } : undefined,
    });
    sockets.push(socket);
    const got: Got = { seats: [], queue: [], admitted: [] };
    socket.on('seats', (m: SeatsMsg) => got.seats.push(m));
    socket.on('queue', (m: Got['queue'][number]) => got.queue.push(m));
    socket.on('admitted', (m: Got['admitted'][number]) => got.admitted.push(m));
    await new Promise<void>((res, rej) => {
      socket.on('connect', res);
      socket.on('connect_error', rej);
    });
    // The ack says the room join finished, so a hold made right after cannot be missed.
    await socket.emitWithAck('watch', { showId: watch });
    return { socket, got };
  }

  const tick = () => worker.get(DiffJob).tick();
  const until = async (cond: () => boolean) => {
    for (let i = 0; i < 150; i++) {
      if (cond()) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('condition not met');
  };
  const quiet = () => new Promise((r) => setTimeout(r, 300));

  it('sends the same diff to watchers on both replicas after a hold', async () => {
    const a = await connect(0);
    const b = await connect(1);
    const f = await fan();
    const before = Date.now();
    expect((await hold(f, seatIds.slice(0, 2))).status).toBe(201);
    const after = Date.now();
    await tick();
    await until(() => a.got.seats.length > 0 && b.got.seats.length > 0);
    const { at } = a.got.seats[0];
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(after);
    expect(await redis.get(`diffat:${showId}`)).toBeNull();
    const want = {
      showId,
      at,
      from: 0,
      v: 1,
      changed: [
        [seatIds[0], 'held'],
        [seatIds[1], 'held'],
      ],
    };
    expect(a.got.seats).toEqual([want]);
    expect(b.got.seats).toEqual([want]);
    expect(await redis.get(`diffv:${showId}`)).toBe('1');
    expect(await redis.smembers('diff:shows')).toEqual([]);
  });

  it('sends nothing to a socket watching another show', async () => {
    const other = await connect(0, undefined, 'some-other-show');
    await hold(await fan(), [seatIds[0]]);
    await tick();
    await quiet();
    expect(other.got.seats).toEqual([]);
  });

  it('batches 100 holds into one message per watcher', async () => {
    const a = await connect(0);
    const b = await connect(1);
    for (let i = 0; i < 100; i++) {
      expect((await hold(await fan(), [seatIds[i]], i % 2)).status).toBe(201);
    }
    await tick();
    await until(() => a.got.seats.length > 0 && b.got.seats.length > 0);
    await tick();
    await quiet();
    for (const c of [a, b]) {
      expect(c.got.seats).toHaveLength(1);
      expect(c.got.seats[0].v).toBe(100);
      expect(c.got.seats[0].changed).toHaveLength(100);
      expect(new Set(c.got.seats[0].changed.map(([id]) => id)).size).toBe(100);
    }
  });

  it('tells a client that missed a batch to re-fetch the map', async () => {
    await hold(await fan(), [seatIds[0]]);
    await tick();
    // This client joins after batch one and still holds the map from before it.
    const c = await connect(0);
    const state: SeatState = { v: 0, seats: new Map() };
    await hold(await fan(), [seatIds[1]]);
    await tick();
    await until(() => c.got.seats.length > 0);
    expect(c.got.seats[0].from).toBe(1);
    expect(applyDiff(state, c.got.seats[0])).toBe('refetch');

    const map = await apps[1].get(ShowsService).seatMap(showId);
    state.v = map.v;
    state.seats = new Map(
      map.seats.map((s) => [s[0] as string, s[2] as never]),
    );
    await hold(await fan(), [seatIds[2]]);
    await tick();
    await until(() => c.got.seats.length > 1);
    expect(applyDiff(state, c.got.seats[1])).toBe('ok');
    expect(state.seats.get(seatIds[2])).toBe('held');
  });

  it('sends admitted to the admitted fan only, and queue to a waiting one', async () => {
    const lucky = await fan();
    const waiting = await fan();
    const viewer = await fan();
    const a = await connect(0, lucky);
    const b = await connect(1, waiting);
    const v = await connect(1, viewer);
    const q = apps[0].get(QueueService);
    await q.join(showId, lucky.id);
    await q.join(showId, waiting.id);
    await redis.zrem(`q:${showId}`, lucky.id);
    await redis.zadd(`admitted:${showId}`, clock.now().getTime(), lucky.id);
    await redis.publish('queue:moved', JSON.stringify({ showId }));
    await until(() => a.got.admitted.length > 0 && b.got.queue.length > 0);
    await quiet();

    expect(a.got.admitted).toHaveLength(1);
    expect(
      apps[0].get(AdmissionService).verify(a.got.admitted[0].pass),
    ).toMatchObject({ sub: lucky.id, show: showId });
    expect(a.got.queue).toEqual([]);
    expect(b.got.admitted).toEqual([]);
    expect(b.got.queue).toEqual([{ position: 1, etaSec: 0 }]);
    expect(v.got.admitted).toEqual([]);
    expect(v.got.queue).toEqual([]);
  });

  it('does not push to a socket whose cookie signature is wrong', async () => {
    const f = await fan();
    await redis.zadd(`admitted:${showId}`, clock.now().getTime(), f.id);
    const forged = { ...f, cookie: f.cookie.replace(/.{4}$/, 'AAAA') };
    const c = await connect(0, forged);
    await redis.publish('queue:moved', JSON.stringify({ showId }));
    await quiet();
    expect(c.got.admitted).toEqual([]);
  });

  it('keeps the chain valid when a commit reaches Redis after a tick saw its version', async () => {
    const c = await connect(0);
    const map = await apps[0].get(ShowsService).seatMap(showId);
    const state: SeatState = {
      v: map.v,
      seats: new Map(map.seats.map((s) => [s[0] as string, s[2] as never])),
    };
    await hold(await fan(), [seatIds[0]]);
    // Commit Y is visible (seat and version) but its ids are not on the list yet.
    await db.seat.update({
      where: { id: seatIds[1] },
      data: { status: 'held' },
    });
    await db.show.update({
      where: { id: showId },
      data: { seatVersion: { increment: 1 } },
    });
    await tick();
    await until(() => c.got.seats.length > 0);
    await redis.rpush(`diff:${showId}`, seatIds[1]);
    await redis.sadd('diff:shows', showId);
    await tick();
    await until(() => c.got.seats.length > 1);

    expect(c.got.seats.map((m) => [m.from, m.v])).toEqual([
      [0, 2],
      [2, 2],
    ]);
    for (const m of c.got.seats) expect(applyDiff(state, m)).toBe('ok');
    expect(state.seats.get(seatIds[0])).toBe('held');
    expect(state.seats.get(seatIds[1])).toBe('held');
  });

  it('treats a malformed cookie as anonymous and keeps serving', async () => {
    const f = await fan();
    const c = await connect(0, { ...f, cookie: 'to_fan=%E0%A4%A' });
    await hold(await fan(), [seatIds[0]]);
    await tick();
    await until(() => c.got.seats.length > 0);
    expect(c.got.seats[0].changed).toEqual([[seatIds[0], 'held']]);
  });

  const moved = () => redis.publish('queue:moved', JSON.stringify({ showId }));

  it('asks Redis as often for many fans as for one', async () => {
    const q = apps[0].get(QueueService);
    const asked = jest.spyOn(apps[0].get<Redis>(REDIS), 'sendCommand');
    const line: Got[] = [];
    const commands: number[] = [];
    try {
      for (const more of [1, 3]) {
        for (let i = 0; i < more; i++) {
          clock.advance(1);
          const f = await fan();
          await q.join(showId, f.id);
          line.push((await connect(0, f)).got);
        }
        for (const got of line) got.queue.length = 0;
        asked.mockClear();
        await moved();
        await until(() => line.every((got) => got.queue.length > 0));
        commands.push(asked.mock.calls.length);
      }
    } finally {
      asked.mockRestore();
    }
    expect(line.map((got) => got.queue[0].position)).toEqual([1, 2, 3, 4]);
    expect(commands[1]).toBe(commands[0]);
  });

  it('sends the pass once per admission, not on every move', async () => {
    const [inside, waiting] = [await fan(), await fan()];
    const at = clock.now().getTime();
    await redis.zadd(`admitted:${showId}`, at, inside.id);
    await apps[0].get(QueueService).join(showId, waiting.id);
    const a = await connect(0, inside);
    const b = await connect(0, waiting);
    const move = async () => {
      const seen = b.got.queue.length;
      await moved();
      await until(() => b.got.queue.length > seen);
      await quiet();
    };
    await move();
    await move();
    expect(a.got.admitted).toHaveLength(1);

    // A later admission ends later, so it is a new pass.
    await redis.zadd(`admitted:${showId}`, at + 1000, inside.id);
    await move();
    expect(a.got.admitted).toHaveLength(2);

    // A second tab, or the same one after a reconnect, has not seen it yet.
    const tab = await connect(0, inside);
    await move();
    expect(tab.got.admitted).toHaveLength(1);
    expect(a.got.admitted).toHaveLength(2);
  });

  // The admit job drops a fan who gives no sign of life for two minutes.
  it('counts a push as a sign of life, but revives nobody', async () => {
    const [waiting, dropped] = [await fan(), await fan()];
    const q = apps[0].get(QueueService);
    for (const f of [waiting, dropped]) await q.join(showId, f.id);
    await redis.zrem(`qhb:${showId}`, dropped.id);
    const { got } = await connect(0, waiting);
    await connect(0, dropped);
    clock.advance(60_000);
    await moved();
    await until(() => got.queue.length > 0);
    expect(await redis.zrange(`qhb:${showId}`, 0, -1, 'WITHSCORES')).toEqual([
      waiting.id,
      String(clock.now().getTime()),
    ]);
  });

  it('survives a failed queue read and pushes on the next move', async () => {
    const f = await fan();
    const { got } = await connect(0, f);
    await redis.zadd(`admitted:${showId}`, clock.now().getTime(), f.id);
    const read = jest
      .spyOn(apps[0].get<Redis>(REDIS), 'multi')
      .mockImplementationOnce(() => {
        // ioredis hangs the refused command on its error, arguments included.
        throw Object.assign(new Error('boom'), { command: { args: [f.id] } });
      });
    const logged = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    try {
      await moved();
      await until(() => logged.mock.calls.length > 0);
      expect(got.admitted).toEqual([]);
      expect(JSON.stringify(logged.mock.calls)).toContain('boom');
      // A fan id in a log line ties a guest to their traffic; the log says what broke only.
      expect(JSON.stringify(logged.mock.calls)).not.toContain(f.id);
      // The replica is still alive and answers the next move.
      await redis.publish('queue:moved', 'not json');
      await moved();
      await until(() => got.admitted.length > 0);
    } finally {
      read.mockRestore();
      logged.mockRestore();
    }
  });

  it('stays quiet when the show ended before the push', async () => {
    const f = await fan();
    await redis.zadd(`admitted:${showId}`, clock.now().getTime(), f.id);
    const { got } = await connect(0, f);
    await db.show.update({
      where: { id: showId },
      data: { endedAt: clock.now() },
    });
    const logged = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    try {
      await moved();
      await quiet();
      expect(got.admitted).toEqual([]);
      expect(logged).not.toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it('reads the version and the seats from one snapshot', async () => {
    const shows = apps[1].get(ShowsService);
    let done = false;
    const writer = (async () => {
      for (let i = 0; i < 60; i++) await hold(await fan(), [seatIds[i]]);
      done = true;
    })();
    // Each hold takes one seat and bumps the version once, so a consistent read
    // always shows as many held seats as its version.
    const reads: [number, number][] = [];
    while (!done) {
      const map = await shows.seatMap(showId);
      reads.push([map.v, map.seats.filter((s) => s[2] !== 'free').length]);
    }
    await writer;
    expect(reads.filter(([v, held]) => v !== held)).toEqual([]);
    expect(reads.some(([v]) => v > 0)).toBe(true);
  });
});
