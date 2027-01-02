import type { Server } from 'http';
import { INestApplication, NotFoundException } from '@nestjs/common';
import { INestApplicationContext } from '@nestjs/common';
import request from 'supertest';
import Redis from 'ioredis';
import { PrismaClient } from '@prisma/client';
import { FixedClock } from '../src/clock';
import { PrismaService } from '../src/prisma.service';
import { AdmitJob } from '../src/queue/admit.job';
import { QueueService } from '../src/queue/queue.service';
import { ShowsService } from '../src/shows/shows.service';
import { bootApi, bootWorker, flushRedis, resetDb } from './helpers';

const ON_SALE = new Date('2026-12-01T10:00:00Z');

describe('queue and admission', () => {
  let app: INestApplication;
  let worker: INestApplicationContext;
  let db: PrismaClient;
  let redis: Redis;
  let clock: FixedClock;
  let rolls: number[];
  let venueId: string;
  let workspaceId: string;

  beforeAll(async () => {
    await resetDb();
    db = new PrismaClient();
    redis = new Redis(process.env.REDIS_URL!);
    const ws = await db.workspace.create({
      data: { slug: 'w', name: 'W', isSeeded: true },
    });
    workspaceId = ws.id;
    venueId = (
      await db.venue.create({
        data: { workspaceId, template: 'theatre500', name: 'Hall' },
      })
    ).id;
  });

  beforeEach(async () => {
    await flushRedis();
    clock = new FixedClock(new Date('2026-12-01T09:00:00Z'));
    rolls = [];
    app = await bootApi({ clock, rng: () => rolls.shift() ?? 0.5 });
    worker = await bootWorker(clock);
  });

  afterEach(async () => {
    await app.close();
    await worker.close();
  });

  afterAll(async () => {
    await db.$disconnect();
    await redis.quit();
  });

  const http = () => request(app.getHttpServer() as Server);
  const queue = () => app.get(QueueService);
  const tick = () => worker.get(AdmitJob).tick();

  async function show(admitPerSecond?: number) {
    const s = await app.get(ShowsService).createShow({
      workspaceId,
      venueId,
      title: 'Evening',
      startsAt: new Date('2026-12-20T19:00:00Z'),
      onSaleAt: ON_SALE,
      mode: 'real',
      kind: 'onsale',
      timings: admitPerSecond ? { admitPerSecond } : undefined,
    });
    return s.id;
  }

  async function fans(n: number) {
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      const f = await db.fan.create({
        data: { displayName: `Guest ${1000 + i}`, ipHash: 'x', isBot: false },
      });
      out.push(f.id);
    }
    return out;
  }

  it('orders pre-sale joiners by random draw, not arrival', async () => {
    const id = await show();
    const [a, b, c] = await fans(3);
    rolls = [0.9, 0.1, 0.5];
    await queue().join(id, a);
    await queue().join(id, b);
    await queue().join(id, c);
    expect(await redis.zrange(`q:${id}`, 0, -1)).toEqual([b, c, a]);
  });

  it('orders joiners after the on-sale instant first in, first out', async () => {
    const id = await show();
    clock.set(ON_SALE);
    const [a, b, c] = await fans(3);
    await queue().join(id, a);
    clock.advance(5);
    await queue().join(id, b);
    clock.advance(5);
    await queue().join(id, c);
    expect(await redis.zrange(`q:${id}`, 0, -1)).toEqual([a, b, c]);
  });

  it('keeps the first place when a fan joins twice', async () => {
    const id = await show();
    const [a, b] = await fans(2);
    rolls = [0.2, 0.6];
    await queue().join(id, a);
    await queue().join(id, b);
    rolls = [0.99];
    expect(await queue().join(id, a)).toEqual({ position: 1 });
  });

  it('admits nothing before the on-sale instant', async () => {
    const id = await show();
    const [a] = await fans(1);
    await queue().join(id, a);
    await tick();
    expect(await redis.zcard(`admitted:${id}`)).toBe(0);
  });

  it('admits admitPerSecond members per tick', async () => {
    const id = await show(3);
    const ids = await fans(5);
    clock.set(ON_SALE);
    for (const f of ids) {
      await queue().join(id, f);
      clock.advance(1);
    }
    await tick();
    expect(await redis.zcard(`admitted:${id}`)).toBe(3);
    expect(await redis.zcard(`q:${id}`)).toBe(2);
    await tick();
    expect(await redis.zcard(`admitted:${id}`)).toBe(5);
  });

  it('never answers "not in the queue" to a fan the tick is admitting', async () => {
    const id = await show(1);
    const [a] = await fans(1);
    clock.set(ON_SALE);
    await queue().join(id, a);

    // Ask for the fan's place after every Redis call the tick makes, the way a poll that
    // lands mid-tick would.
    const job = worker.get<AdmitJob, { redis: Redis }>(AdmitJob);
    const real = job.redis;
    const seen: string[] = [];
    job.redis = new Proxy(real, {
      get(target, key, receiver) {
        const v = Reflect.get(target, key, receiver) as unknown;
        if (typeof v !== 'function') return v;
        return async (...args: unknown[]) => {
          const out = await (v as (...a: unknown[]) => unknown).apply(
            target,
            args,
          );
          try {
            seen.push((await queue().me(id, a)).state);
          } catch (e) {
            seen.push(e instanceof NotFoundException ? 'gone' : 'error');
          }
          return out;
        };
      },
    });
    try {
      await tick();
    } finally {
      job.redis = real;
    }

    expect(seen).not.toContain('gone');
    expect(seen.at(-1)).toBe('admitted');
  });

  it('never answers "not in the queue" to a poll that a tick overtakes', async () => {
    // The other half of the race: a whole tick runs after the nth answer the poll gets from
    // Redis, for every n until the poll needs no more answers.
    const service = app.get<QueueService, { redis: Redis }>(QueueService);
    const real = service.redis;
    let tickAfter = 0;
    let answers = 0;
    const overtaken = <T extends object>(target: T): T =>
      new Proxy(target, {
        get(t, key) {
          const v = Reflect.get(t, key) as unknown;
          if (typeof v !== 'function') return v;
          return (...args: unknown[]) => {
            const out = (v as (...a: unknown[]) => unknown).apply(t, args);
            // multi() and the calls chained on it hand back the pipeline, not an answer.
            if (!(out instanceof Promise)) return overtaken(out as object);
            return out.then(async (answer: unknown) => {
              if (++answers === tickAfter) await tick();
              return answer;
            });
          };
        },
      });

    clock.set(ON_SALE);
    const seen: string[] = [];
    do {
      const id = await show(1);
      const [a] = await fans(1);
      await queue().join(id, a);
      tickAfter += 1;
      answers = 0;
      service.redis = overtaken(real);
      try {
        seen.push((await queue().me(id, a)).state);
      } catch (e) {
        seen.push(e instanceof NotFoundException ? 'gone' : 'error');
      } finally {
        service.redis = real;
      }
      // The tick really ran in between, or the poll was through before its turn came.
      const admitted = (await redis.zscore(`admitted:${id}`, a)) !== null;
      expect(admitted).toBe(answers >= tickAfter);
    } while (answers >= tickAfter);

    expect(seen.length).toBeGreaterThan(1);
    expect(seen.filter((s) => s !== 'waiting' && s !== 'admitted')).toEqual([]);
  });

  it('drops a member with no heartbeat for 2 minutes', async () => {
    const id = await show();
    const [a, b] = await fans(2);
    clock.set(new Date('2026-12-01T09:57:00Z'));
    await queue().join(id, a);
    await queue().join(id, b);
    clock.set(new Date('2026-12-01T09:58:00Z'));
    await queue().me(id, a);
    clock.set(ON_SALE);
    await tick();

    expect(await redis.zscore(`admitted:${id}`, a)).not.toBeNull();
    expect(await redis.zscore(`admitted:${id}`, b)).toBeNull();
    expect(await redis.zscore(`q:${id}`, b)).toBeNull();
    expect(await redis.zscore(`qhb:${id}`, b)).toBeNull();
  });

  const passExp = (pass: string) =>
    (
      JSON.parse(Buffer.from(pass.split('.')[1], 'base64url').toString()) as {
        exp: number;
      }
    ).exp;

  it('dates the pass from admission, not from the latest poll', async () => {
    const id = await show();
    const [a] = await fans(1);
    clock.set(ON_SALE);
    await queue().join(id, a);
    await tick();
    const admittedAt = clock.now().getTime();
    clock.advance(5 * 60_000);
    const me = await queue().me(id, a);
    expect(me.state).toBe('admitted');
    expect(passExp((me as { pass: string }).pass)).toBe(
      (admittedAt + 10 * 60_000) / 1000,
    );
  });

  it('ends the admission after 10 minutes: no pass, no new one, rejoin', async () => {
    const id = await show();
    const [a] = await fans(1);
    clock.set(ON_SALE);
    await queue().join(id, a);
    await tick();
    clock.advance(10 * 60_000 + 1000);
    await expect(queue().me(id, a)).rejects.toThrow(NotFoundException);
    await tick();
    expect(await redis.zscore(`admitted:${id}`, a)).toBeNull();
    expect(await queue().join(id, a)).toEqual({ position: 1 });
  });

  it('answers 404 to the queue of a show that has ended', async () => {
    const id = await show();
    const [a] = await fans(1);
    await queue().join(id, a);
    await db.show.update({ where: { id }, data: { endedAt: clock.now() } });
    // The show row is cached for a second of wall time.
    await new Promise((r) => setTimeout(r, 1100));
    // The web tells this 404 from "you lost your place" by the code in the body.
    for (const call of [queue().me(id, a), queue().join(id, a)]) {
      await expect(call).rejects.toThrow(NotFoundException);
      await expect(call).rejects.toMatchObject({
        response: { error: 'show_ended' },
      });
    }
  });

  it('reads the show from Postgres at most once a second while fans poll', async () => {
    const id = await show();
    const ids = await fans(20);
    for (const f of ids) await queue().join(id, f);
    const reads = jest.spyOn(app.get(PrismaService).show, 'findUnique');
    try {
      for (const f of ids) await queue().me(id, f);
      expect(reads.mock.calls.length).toBeLessThanOrEqual(1);
    } finally {
      reads.mockRestore();
    }
  });

  it('publishes queue:moved when members move', async () => {
    const id = await show();
    const [a] = await fans(1);
    clock.set(ON_SALE);
    await queue().join(id, a);
    const sub = new Redis(process.env.REDIS_URL!);
    const got = new Promise<string>((resolve) =>
      sub.on('message', (_c, m) => resolve(m)),
    );
    await sub.subscribe('queue:moved');
    await tick();
    expect(JSON.parse(await got)).toEqual({ showId: id });
    await sub.quit();
  });

  describe('over http', () => {
    async function guest() {
      const agent = request.agent(app.getHttpServer() as Server);
      await agent.post('/fans/me').expect(201);
      return agent;
    }

    it('401s without a fan cookie', async () => {
      const id = await show();
      await http().post(`/queue/${id}/join`).expect(401);
      await http().get(`/queue/${id}/me`).expect(401);
    });

    it('reports position, fans ahead and an eta, then the pass', async () => {
      const id = await show(3);
      clock.set(ON_SALE);
      const agents: ReturnType<typeof request.agent>[] = [];
      for (let i = 0; i < 8; i++) {
        const g = await guest();
        await g.post(`/queue/${id}/join`).expect(201);
        clock.advance(1);
        agents.push(g);
      }
      const last = (await agents[7].get(`/queue/${id}/me`).expect(200))
        .body as unknown;
      expect(last).toEqual({
        state: 'waiting',
        position: 8,
        aheadOf: 7,
        etaSec: 3,
      });

      await tick();
      const first = (await agents[0].get(`/queue/${id}/me`).expect(200))
        .body as {
        state: string;
        pass: string;
      };
      expect(first.state).toBe('admitted');
      expect(first.pass.split('.')).toHaveLength(3);
    });

    it('404s for a fan who never joined', async () => {
      const id = await show();
      const g = await guest();
      await g.get(`/queue/${id}/me`).expect(404);
    });
  });
});
