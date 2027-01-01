/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment -- response bodies are read as loose JSON */
import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import request from 'supertest';
import { SweepSchedule } from '../src/holds/sweep.job';
import { PayWorkers } from '../src/pay/pay-workers';
import { StubTickerSchedule } from '../src/pay/stub-ticker.job';
import { PurgeJob } from '../src/purge/purge.job';
import { AdmitSchedule } from '../src/queue/admit.job';
import { BotsWorker } from '../src/race/bots.job';
import { bootApi, bootWorker, flushRedis, resetDb } from './helpers';

const API = 'http://127.0.0.1:4130';
const MIN = 60_000;

describe('visitor workspaces, shows and bots', () => {
  let api: INestApplication;
  let worker: INestApplication;
  let db: PrismaClient;
  let redis: Redis;

  const http = () => request(api.getHttpServer() as Server);
  const cookieOf = (res: request.Response) =>
    String((res.headers['set-cookie'] as unknown as string[])[0]).split(';')[0];
  const create = (body: Record<string, unknown>) =>
    http().post('/org/workspaces').send(body);
  const clearLimit = async () => {
    const keys = await redis.keys('lim:ws:*');
    if (keys.length) await redis.del(...keys);
  };
  const sold = (showId: string) =>
    db.seat.count({ where: { showId, status: 'sold' } });
  // Every table with this text anywhere in one of its rows.
  const tablesHolding = async (text: string) => {
    const tables = await db.$queryRaw<{ name: string }[]>`
      SELECT table_name AS name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
    const holding: string[] = [];
    for (const { name } of tables) {
      const [{ found }] = await db.$queryRawUnsafe<{ found: boolean }[]>(
        `SELECT EXISTS (SELECT 1 FROM "${name}" t WHERE strpos(t::text, $1) > 0) AS found`,
        text,
      );
      if (found) holding.push(name);
    }
    return holding.sort();
  };

  beforeAll(async () => {
    process.env.PUBLIC_API_URL = API;
    process.env.WEBHOOK_URL = `${API}/stripe/webhook`;
    process.env.BOT_KEY ||= 'bot_e2e_only';
    process.env.STUB_WEBHOOK_SECRET ||= 'whsec_e2e_only';
    process.env.ORG_BOTS = '30';
    delete process.env.STRIPE_WEBHOOK_SECRET;
    await resetDb();
    await flushRedis();
    api = await bootApi({ port: 4130 });
    worker = await bootWorker();
    await worker.get(AdmitSchedule).start();
    await worker.get(StubTickerSchedule).start();
    await worker.get(SweepSchedule).start();
    worker.get(PayWorkers).start();
    worker.get(BotsWorker).start();
    db = new PrismaClient();
    redis = new Redis(process.env.REDIS_URL!);
  });

  afterAll(async () => {
    await worker.close();
    await api.close();
    await db.$disconnect();
    await redis.quit();
  });

  it('creates workspace, owner, venue, show and seats in one go and sets the organizer cookie', async () => {
    const startsAt = new Date(Date.now() + 60 * MIN);
    const res = await create({
      template: 'club',
      title: 'Night One',
      startsAt: startsAt.toISOString(),
    }).expect(201);
    expect(cookieOf(res)).toMatch(/^to_org=s%3A/);
    const { workspaceId, showId, memberId } = res.body;
    const members = await db.member.findMany({ where: { workspaceId } });
    expect(members).toEqual([
      expect.objectContaining({ id: memberId, role: 'owner' }),
    ]);
    const show = await db.show.findUniqueOrThrow({ where: { id: showId } });
    expect(show.workspaceId).toBe(workspaceId);
    expect(show.payoutAt!.getTime()).toBe(startsAt.getTime() + 2 * MIN);
    expect(await db.seat.count({ where: { showId } })).toBe(200);
    expect(
      await db.auditLog.count({
        where: { workspaceId, action: 'show.create' },
      }),
    ).toBe(1);
    const me = await http()
      .get('/org/me')
      .set('Cookie', cookieOf(res))
      .expect(200);
    expect(me.body.role).toBe('owner');
  });

  it('queues the Stripe account with nothing about the visitor in the job', async () => {
    const savedKey = process.env.STRIPE_SECRET_KEY;
    process.env.STRIPE_SECRET_KEY = 'sk_test_e2e_only';
    try {
      const res = await create({ template: 'club', title: 'Queued' }).expect(
        201,
      );
      const { workspaceId } = res.body;
      // The connect worker isn't started here, so the job waits.
      const data = await redis.hget(
        `bull:connect:connect-create-${workspaceId}`,
        'data',
      );
      expect(JSON.parse(data!)).toEqual({ workspaceId });
    } finally {
      if (savedKey === undefined) delete process.env.STRIPE_SECRET_KEY;
      else process.env.STRIPE_SECRET_KEY = savedKey;
      await clearLimit();
    }
  });

  it('defaults startsAt to 30 minutes ahead and refuses one outside 5 min to 23 h', async () => {
    const res = await create({ template: 'arena', title: 'Default' }).expect(
      201,
    );
    const show = await db.show.findUniqueOrThrow({
      where: { id: res.body.showId },
    });
    expect(
      Math.abs(show.startsAt.getTime() - (Date.now() + 30 * MIN)),
    ).toBeLessThan(MIN);
    expect(await db.seat.count({ where: { showId: show.id } })).toBe(1200);
    for (const ms of [24 * 60 * MIN, 2 * MIN]) {
      const bad = await create({
        template: 'theatre',
        title: 'Late',
        startsAt: new Date(Date.now() + ms).toISOString(),
      }).expect(400);
      expect(bad.body.code).toBe('starts_at_range');
    }
    await create({ template: 'stadium', title: 'Nope' }).expect(400);
  });

  it('allows 3 workspaces per IP per day, then 429', async () => {
    await clearLimit();
    for (let i = 0; i < 3; i++)
      await create({ template: 'club', title: `W${i}` }).expect(201);
    const res = await create({ template: 'club', title: 'W4' }).expect(429);
    expect(res.body.code).toBe('workspace_limit');
    await clearLimit();
  });

  it('keeps nothing the visitor typed, nor the hash of their address, after a day', async () => {
    await clearLimit();
    const res = await create({
      template: 'club',
      title: 'Ana marries Tom',
    }).expect(201);
    const where = { id: res.body.workspaceId as string };
    expect(await tablesHolding('Ana marries Tom')).toContain('Show');
    await db.workspace.update({
      where,
      data: { createdAt: new Date(Date.now() - 25 * 60 * MIN) },
    });
    await worker.get(PurgeJob).tick();
    expect(await tablesHolding('Ana marries Tom')).toEqual([]);
    const ws = await db.workspace.findUniqueOrThrow({ where });
    expect(ws.purgedAt).not.toBeNull();
    expect(ws.createdIpHash).toBeNull();
  });

  it('changes a tier price, bots fill only this workspace show, then sold tiers are locked', async () => {
    const a = await create({ template: 'club', title: 'A' }).expect(201);
    const b = await create({ template: 'club', title: 'B' }).expect(201);
    const owner = cookieOf(a);
    const showA = a.body.showId as string;

    const priced = await http()
      .patch(`/org/shows/${showA}/prices`)
      .set('Cookie', owner)
      .send({ tiers: [{ fromCents: 3500, toCents: 4000 }] })
      .expect(200);
    expect(priced.body.changed).toBe(200);
    expect(
      await db.seat.count({ where: { showId: showA, priceCents: 4000 } }),
    ).toBe(200);
    expect(
      await db.auditLog.count({
        where: { workspaceId: a.body.workspaceId, action: 'price.change' },
      }),
    ).toBe(1);

    // Another workspace's show is not found, even for an owner.
    await http()
      .post(`/org/shows/${b.body.showId as string}/bots`)
      .set('Cookie', owner)
      .expect(404);

    await http()
      .post(`/org/shows/${showA}/bots`)
      .set('Cookie', owner)
      .expect(201);
    const again = await http()
      .post(`/org/shows/${showA}/bots`)
      .set('Cookie', owner)
      .expect(429);
    expect(again.body.code).toBe('bots_cooldown');

    const deadline = Date.now() + 90_000;
    while ((await sold(showA)) === 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1000));
    }
    expect(await sold(showA)).toBeGreaterThan(0);
    expect(await sold(b.body.showId as string)).toBe(0);
    expect(
      await db.order.count({ where: { showId: showA, isSimulated: false } }),
    ).toBe(0);

    const locked = await http()
      .patch(`/org/shows/${showA}/prices`)
      .set('Cookie', owner)
      .send({ tiers: [{ fromCents: 4000, toCents: 4500 }] })
      .expect(409);
    expect(locked.body.code).toBe('tier_has_sales');
  }, 120_000);
});
