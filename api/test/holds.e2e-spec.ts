import { createHmac } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { FixedClock } from '../src/clock';
import { HoodEvent } from '../src/seats/hood-bus';
import { HoldsService } from '../src/holds/holds.service';
import { AdmissionService } from '../src/queue/admission.service';
import { ShowsService } from '../src/shows/shows.service';
import { bootApi, flushRedis, resetDb } from './helpers';

const PORTS = [4130, 4131];

interface Body {
  holdId: string;
  heldUntil: string;
  seatIds: string[];
}

const json = (r: Response) => r.json() as Promise<Body>;

describe('holds', () => {
  let a: INestApplication;
  let b: INestApplication;
  let db: PrismaClient;
  let redis: Redis;
  let workspaceId: string;
  let venueId: string;
  let showId: string;
  let seatIds: string[];
  let n = 0;

  beforeAll(async () => {
    await resetDb();
    db = new PrismaClient();
    redis = new Redis(process.env.REDIS_URL!);
    const clock = new FixedClock();
    a = await bootApi({ clock, port: PORTS[0] });
    b = await bootApi({ clock, port: PORTS[1] });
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
  });

  beforeEach(async () => {
    await flushRedis();
    showId = (
      await a.get(ShowsService).createShow({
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

  afterAll(async () => {
    await a.close();
    await b.close();
    await db.$disconnect();
    await redis.quit();
  });

  async function fan(isBot = false) {
    const f = await db.fan.create({
      data: { displayName: `Guest ${1000 + n++}`, ipHash: 'x', isBot },
    });
    const sig = createHmac('sha256', process.env.COOKIE_SECRET!)
      .update(f.id)
      .digest('base64')
      .replace(/=+$/, '');
    return {
      id: f.id,
      cookie: `to_fan=${encodeURIComponent(`s:${f.id}.${sig}`)}`,
      pass: a.get(AdmissionService).sign(f.id, showId),
    };
  }

  type Fan = Awaited<ReturnType<typeof fan>>;

  function call(
    method: string,
    path: string,
    f?: Fan,
    body?: unknown,
    replica = 0,
    pass = f?.pass,
  ) {
    return fetch(`http://127.0.0.1:${PORTS[replica % 2]}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(f && { cookie: f.cookie }),
        ...(pass && { 'x-admission': pass }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  const take = (f: Fan, ids: string[], replica = 0) =>
    call('POST', `/shows/${showId}/holds`, f, { seatIds: ids }, replica);

  const version = async () =>
    (await db.show.findUniqueOrThrow({ where: { id: showId } })).seatVersion;

  it('gives one seat to exactly one of 50 fans across two replicas', async () => {
    const fans = await Promise.all(Array.from({ length: 50 }, () => fan()));
    const res = await Promise.all(fans.map((f, i) => take(f, [seatIds[0]], i)));
    const bodies = await Promise.all(res.map(json));
    const won = res.flatMap((r, i) => (r.status === 201 ? [i] : []));
    expect(won).toHaveLength(1);
    expect(res.filter((r) => r.status === 409)).toHaveLength(49);
    for (const [i, r] of res.entries()) {
      if (r.status === 409) {
        expect(bodies[i]).toEqual({ error: 'taken', seatIds: [seatIds[0]] });
      }
    }
    const seat = await db.seat.findUniqueOrThrow({ where: { id: seatIds[0] } });
    expect(seat.status).toBe('held');
    expect(seat.holdId).toBe(bodies[won[0]].holdId);
    expect(await db.hold.count({ where: { showId } })).toBe(1);
  });

  it('sets heldUntil from the clock plus the show hold time', async () => {
    const f = await fan();
    const res = await take(f, [seatIds[0]]);
    const body = await json(res);
    expect(body.heldUntil).toBe('2026-12-01T10:08:00.000Z');
    expect(body.seatIds).toEqual([seatIds[0]]);
  });

  it('names the sold seat and leaves the other three free', async () => {
    await db.seat.update({
      where: { id: seatIds[2] },
      data: { status: 'sold' },
    });
    const f = await fan();
    const res = await take(f, seatIds.slice(0, 4));
    expect(res.status).toBe(409);
    expect(await json(res)).toEqual({ error: 'taken', seatIds: [seatIds[2]] });
    const free = await db.seat.count({
      where: { id: { in: seatIds.slice(0, 4) }, status: 'free' },
    });
    expect(free).toBe(3);
    expect(await db.hold.count({ where: { showId } })).toBe(0);
  });

  it('pushes nothing and keeps the version when a take rolls back', async () => {
    await db.seat.update({
      where: { id: seatIds[0] },
      data: { status: 'sold' },
    });
    const f = await fan();
    await expect(
      a.get(HoldsService).take(showId, f.id, seatIds.slice(0, 2), 'stub'),
    ).rejects.toThrow();
    expect(await redis.llen(`diff:${showId}`)).toBe(0);
    expect(await version()).toBe(0);
  });

  it('bumps the version once and pushes the ids on a good take', async () => {
    const f = await fan();
    await take(f, seatIds.slice(0, 3));
    expect(await version()).toBe(1);
    expect(await redis.lrange(`diff:${showId}`, 0, -1)).toEqual(
      seatIds.slice(0, 3),
    );
    expect(await redis.smembers('diff:shows')).toEqual([showId]);
  });

  it('refuses 7 seats with too_many', async () => {
    const res = await take(await fan(), seatIds.slice(0, 7));
    expect(res.status).toBe(400);
    expect(await json(res)).toEqual({ error: 'too_many' });
  });

  it('refuses empty and duplicate seat lists', async () => {
    const f = await fan();
    for (const ids of [[], [seatIds[0], seatIds[0]]]) {
      const res = await take(f, ids);
      expect(res.status).toBe(400);
      expect(await json(res)).toEqual({ error: 'bad_seats' });
    }
  });

  it('refuses seats that belong to another show', async () => {
    const other = await a.get(ShowsService).createShow({
      workspaceId,
      venueId,
      title: 'Other',
      startsAt: new Date('2026-12-21T19:00:00Z'),
      onSaleAt: new Date('2026-12-01T10:00:00Z'),
      mode: 'real',
      kind: 'onsale',
    });
    const foreign = await db.seat.findFirstOrThrow({
      where: { showId: other.id },
    });
    const res = await take(await fan(), [foreign.id]);
    expect(res.status).toBe(400);
    expect(await json(res)).toEqual({ error: 'bad_seats' });
  });

  it('refuses a second active hold and names the first', async () => {
    const f = await fan();
    const first = await json(await take(f, [seatIds[0]]));
    const res = await take(f, [seatIds[1]], 1);
    expect(res.status).toBe(409);
    expect(await json(res)).toEqual({
      error: 'active_hold',
      holdId: first.holdId,
    });
    expect(
      (await db.seat.findUniqueOrThrow({ where: { id: seatIds[1] } })).status,
    ).toBe('free');
  });

  it('401s without a pass, with another fan pass, and for another show', async () => {
    const f = await fan();
    const g = await fan();
    expect(
      (await call('POST', `/shows/${showId}/holds`, f, { seatIds: [] }, 0, ''))
        .status,
    ).toBe(401);
    expect((await take({ ...f, pass: g.pass }, [seatIds[0]])).status).toBe(401);
    const wrongShow = a.get(AdmissionService).sign(f.id, 'other');
    expect((await take({ ...f, pass: wrongShow }, [seatIds[0]])).status).toBe(
      401,
    );
  });

  it('stops selling once the show has started or its workspace is purged', async () => {
    const show = await db.show.findUniqueOrThrow({ where: { id: showId } });
    await db.show.update({
      where: { id: showId },
      data: { startsAt: new Date('2000-01-01T00:00:00Z') },
    });
    const started = await take(await fan(), seatIds.slice(0, 1));
    await db.show.update({
      where: { id: showId },
      data: { startsAt: show.startsAt },
    });
    expect(started.status).toBe(409);
    expect(await json(started)).toEqual({ error: 'sales_closed' });

    await db.workspace.update({
      where: { id: workspaceId },
      data: { purgedAt: new Date() },
    });
    const purged = await take(await fan(), seatIds.slice(0, 1));
    await db.workspace.update({
      where: { id: workspaceId },
      data: { purgedAt: null },
    });
    expect(purged.status).toBe(409);
    expect(await json(purged)).toEqual({ error: 'sales_closed' });
  });

  it('404s on a naive-mode show', async () => {
    const naive = await a.get(ShowsService).createShow({
      workspaceId,
      venueId,
      title: 'Naive',
      startsAt: new Date('2026-12-22T19:00:00Z'),
      onSaleAt: new Date('2026-12-01T10:00:00Z'),
      mode: 'naive',
      kind: 'race',
    });
    const f = await fan();
    const seat = await db.seat.findFirstOrThrow({
      where: { showId: naive.id },
    });
    const pass = a.get(AdmissionService).sign(f.id, naive.id);
    const res = await call(
      'POST',
      `/shows/${naive.id}/holds`,
      f,
      { seatIds: [seat.id] },
      0,
      pass,
    );
    expect(res.status).toBe(404);
  });

  it('uses the stub for bots and the configured provider for humans', async () => {
    const human = await fan();
    const bot = await fan(true);
    await take(human, [seatIds[0]]);
    await take(bot, [seatIds[1]]);
    const holds = await db.hold.findMany({ where: { showId } });
    const byFan = (id: string) => holds.find((h) => h.fanId === id)!.provider;
    expect(byFan(human.id)).toBe('stripe');
    expect(byFan(bot.id)).toBe('stub');
  });

  it('refuses a human hold on a race show and lets a bot through', async () => {
    const race = await a.get(ShowsService).createShow({
      workspaceId,
      venueId,
      title: 'this store',
      startsAt: new Date('2026-12-22T19:00:00Z'),
      onSaleAt: new Date('2026-12-01T10:00:00Z'),
      mode: 'real',
      kind: 'race',
    });
    const seats = await db.seat.findMany({
      where: { showId: race.id },
      take: 2,
    });
    const hold = (f: Fan, seatId: string) =>
      call(
        'POST',
        `/shows/${race.id}/holds`,
        f,
        { seatIds: [seatId] },
        0,
        a.get(AdmissionService).sign(f.id, race.id),
      );
    const human = await fan();
    const refused = await hold(human, seats[0].id);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'race_show' });
    expect(await db.hold.count({ where: { showId: race.id } })).toBe(0);

    const bot = await fan(true);
    const res = await hold(bot, seats[1].id);
    expect(res.status).toBe(201);
    const { holdId } = await json(res);
    expect(
      (await db.hold.findUniqueOrThrow({ where: { id: holdId } })).provider,
    ).toBe('stub');
  });

  describe('release and resume', () => {
    it('frees the seats and bumps the version on DELETE', async () => {
      const f = await fan();
      const { holdId } = await json(await take(f, seatIds.slice(0, 2)));
      const res = await call('DELETE', `/holds/${holdId}`, f, undefined, 1);
      expect(res.status).toBe(204);
      const seats = await db.seat.findMany({
        where: { id: { in: seatIds.slice(0, 2) } },
      });
      for (const s of seats) {
        expect(s).toMatchObject({
          status: 'free',
          holdId: null,
          heldUntil: null,
        });
      }
      expect(
        (await db.hold.findUniqueOrThrow({ where: { id: holdId } })).status,
      ).toBe('released');
      expect(await version()).toBe(2);
      expect((await take(await fan(), [seatIds[0]])).status).toBe(201);
    });

    it('404s for a hold that is not the caller own', async () => {
      const f = await fan();
      const { holdId } = await json(await take(f, [seatIds[0]]));
      expect(
        (await call('DELETE', `/holds/${holdId}`, await fan())).status,
      ).toBe(404);
      expect((await call('DELETE', `/holds/nope`, f)).status).toBe(404);
    });

    it('refuses to release a paying hold', async () => {
      const f = await fan();
      const { holdId } = await json(await take(f, [seatIds[0]]));
      await db.hold.update({
        where: { id: holdId },
        data: { status: 'paying' },
      });
      const res = await call('DELETE', `/holds/${holdId}`, f);
      expect(res.status).toBe(409);
      expect(await json(res)).toEqual({ error: 'paying' });
    });

    it('refuses to release a hold twice', async () => {
      const f = await fan();
      const { holdId } = await json(await take(f, [seatIds[0]]));
      await call('DELETE', `/holds/${holdId}`, f);
      const res = await call('DELETE', `/holds/${holdId}`, f);
      expect(res.status).toBe(409);
      expect(await json(res)).toEqual({ error: 'not_active' });
    });

    it('returns the active hold on GET /holds/mine, 404 when none', async () => {
      const f = await fan();
      expect((await call('GET', `/holds/mine?show=${showId}`, f)).status).toBe(
        404,
      );
      const made = await json(await take(f, seatIds.slice(0, 2)));
      const res = await call(
        'GET',
        `/holds/mine?show=${showId}`,
        f,
        undefined,
        1,
      );
      expect(res.status).toBe(200);
      expect(await json(res)).toEqual({
        holdId: made.holdId,
        seatIds: seatIds.slice(0, 2),
        status: 'held',
        heldUntil: made.heldUntil,
        payingUntil: null,
      });
    });
  });

  it('publishes hood events without fan ids', async () => {
    const sub = new Redis(process.env.REDIS_URL!);
    const got: string[] = [];
    sub.on('message', (_c, m) => got.push(m));
    await sub.subscribe('hood');
    const f = await fan();
    const { holdId } = await json(await take(f, [seatIds[0]]));
    await take(await fan(), [seatIds[0]]);
    await call('DELETE', `/holds/${holdId}`, f);
    await new Promise((r) => setTimeout(r, 200));
    await sub.quit();
    const events = got.map((m) => JSON.parse(m) as HoodEvent);
    expect(events.map((e) => e.kind)).toEqual([
      'hold.taken',
      'hold.refused',
      'hold.released',
    ]);
    expect(events[1].detail.reason).toBe('taken');
    expect(events[0].at).toBe('2026-12-01T10:00:00.000Z');
    expect(got.join()).not.toContain(f.id);
  });
});
