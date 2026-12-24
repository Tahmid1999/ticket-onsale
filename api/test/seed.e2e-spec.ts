import { INestApplication, INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { makeQueue, QUEUES } from '../src/queues';
import { SweepSchedule } from '../src/holds/sweep.job';
import { PayWorkers } from '../src/pay/pay-workers';
import { StubTickerSchedule } from '../src/pay/stub-ticker.job';
import { AdmitSchedule } from '../src/queue/admit.job';
import { BotsWorker } from '../src/race/bots.job';
import { RolloverJob, RolloverSchedule } from '../src/seed/rollover.job';
import { Seeder, SeedModule } from '../src/seed/seed';
import { bootApi, bootWorker, flushRedis, resetDb } from './helpers';
import { TEST_ADMIN_PASSWORD } from './env';

const API = 'http://127.0.0.1:4130';
const TARGET = 24;
const HOUR = 3_600_000;

// Real bot timings, real stub, over HTTP: the same path the production seed takes, only
// with fewer seats so the suite stays under a couple of minutes.
describe('seed and weekly rollover', () => {
  const db = new PrismaClient({
    datasources: { db: { url: process.env.DATABASE_URL } },
  });
  let api: INestApplication;
  let worker: INestApplicationContext;
  let seeding: INestApplicationContext;
  const savedKey = process.env.STRIPE_SECRET_KEY;

  const sold = (showId: string) =>
    db.seat.count({ where: { showId, status: 'sold' } });
  const open = () => db.show.findFirstOrThrow({ where: { endedAt: null } });
  // Rows a second seed run must not add to.
  const counts = async () => ({
    workspaces: await db.workspace.count(),
    shows: await db.show.count(),
    orders: await db.order.count(),
    ledger: await db.ledgerEntry.count(),
    audit: await db.auditLog.count(),
    recon: await db.reconRun.count(),
  });

  async function expectSettledAndSimulated() {
    const rows = await db.ledgerEntry.findMany();
    const sums = new Map<string, number>();
    for (const r of rows)
      sums.set(r.txnId, (sums.get(r.txnId) ?? 0) + r.amountCents);
    for (const sum of sums.values()) expect(sum).toBe(0);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.isSimulated)).toBe(true);
    expect(await db.order.count({ where: { isSimulated: false } })).toBe(0);
    expect(await db.order.count({ where: { payment: 'authorized' } })).toBe(0);
    expect(await db.seat.count({ where: { status: { in: ['paying'] } } })).toBe(
      0,
    );
    expect(
      await db.stubIntent.count({
        where: { status: { in: ['processing', 'requires_capture'] } },
      }),
    ).toBe(0);
  }

  beforeAll(async () => {
    process.env.PUBLIC_API_URL = API;
    process.env.WEBHOOK_URL = `${API}/stripe/webhook`;
    process.env.BOT_KEY ||= 'bot_e2e_only';
    process.env.STUB_WEBHOOK_SECRET ||= 'whsec_e2e_only';
    process.env.SEED_TARGET = String(TARGET);
    delete process.env.STRIPE_WEBHOOK_SECRET;
    // Tests never reach Stripe: without a key the seed's card orders go through the stub.
    // Blank, not deleted: each new PrismaClient loads .env again and would put it back.
    process.env.STRIPE_SECRET_KEY = '';
    await resetDb();
    await flushRedis();
    api = await bootApi({ port: 4130 });
    worker = await bootWorker();
    await worker.get(AdmitSchedule).start();
    await worker.get(StubTickerSchedule).start();
    await worker.get(SweepSchedule).start();
    worker.get(PayWorkers).start();
    worker.get(BotsWorker).start();
    seeding = await Test.createTestingModule({
      imports: [SeedModule],
    })
      .compile()
      .then((m) => m.init());
  });

  afterAll(async () => {
    await seeding.close();
    await worker.close();
    await api.close();
    await db.$disconnect();
    if (savedKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = savedKey;
  });

  it('has nothing to catch up on before the first seed', async () => {
    await worker.get(RolloverJob).catchUp(new Date());
    expect(await db.show.count()).toBe(0);
  });

  it('refuses to seed when a workspace already exists', async () => {
    await db.workspace.create({
      data: { slug: 'x', name: 'X', isSeeded: false },
    });
    await expect(seeding.get(Seeder).run()).rejects.toThrow(/seed refused/);
    expect(await db.show.count()).toBe(0);
    await resetDb();
  });

  it('seeds one workspace, a past show and one on-sale show, sold by bots through the stub', async () => {
    const before = Date.now();
    await seeding.get(Seeder).run();

    const workspaces = await db.workspace.findMany();
    expect(workspaces).toHaveLength(1);
    expect(workspaces[0].isSeeded).toBe(true);
    expect(workspaces[0].accountStatus).toBe('none');
    expect(await db.show.count()).toBe(2);
    const show = await open();
    expect(show.kind).toBe('onsale');
    expect(show.endedAt).toBeNull();
    expect(show.onSaleAt.getTime()).toBeLessThanOrEqual(Date.now());
    const week = 7 * 86_400_000;
    expect(Math.abs(show.startsAt.getTime() - (before + week))).toBeLessThan(
      120_000,
    );
    expect(await db.seat.count({ where: { showId: show.id } })).toBe(500);
    const n = await sold(show.id);
    expect(n).toBeGreaterThanOrEqual(TARGET - 10);
    expect(n).toBeLessThanOrEqual(TARGET + 5);
    expect(
      await db.ticket.count({ where: { order: { showId: show.id } } }),
    ).toBe(n);
    await expectSettledAndSimulated();

    const demo = await fetch(`${API}/shows/demo`);
    expect(demo.status).toBe(200);
    expect(await demo.json()).toEqual({ id: show.id });
  }, 240_000);

  it('leaves a past show: sold by bots, one card order refunded, the rest paid out, recon ok', async () => {
    const past = await db.show.findFirstOrThrow({
      where: { endedAt: { not: null } },
    });
    expect(past.startsAt.getTime()).toBeLessThan(Date.now());
    expect(past.payoutAt!.getTime()).toBe(past.startsAt.getTime() + 3 * HOUR);
    expect(past.payoutAt!.getTime()).toBeLessThanOrEqual(Date.now());
    expect(await sold(past.id)).toBeGreaterThanOrEqual(TARGET - 10 + 8);

    const orders = await db.order.findMany({
      where: { showId: past.id },
      include: { fan: true },
    });
    expect(orders.every((o) => o.payment === 'captured')).toBe(true);
    const cards = orders.filter((o) => !o.fan.isBot);
    expect(cards).toHaveLength(4);
    const refunded = orders.filter((o) => o.refundState === 'done');
    expect(refunded).toHaveLength(1);
    expect(refunded[0].fan.isBot).toBe(false);
    expect(refunded[0].payoutState).toBe('none');
    const paid = orders.filter((o) => o.payoutState === 'done');
    expect(paid).toHaveLength(orders.length - 1);
    expect(paid.filter((o) => !o.fan.isBot)).toHaveLength(3);
    // Refunded after the start, so its seats stay sold and its tickets are revoked.
    expect(
      await db.ticket.count({
        where: { orderId: refunded[0].id, revokedAt: null },
      }),
    ).toBe(0);
    expect(
      await db.auditLog.count({
        where: { action: 'refund', entityId: refunded[0].id },
      }),
    ).toBe(1);
    expect(await db.auditLog.count({ where: { action: 'payout' } })).toBe(
      paid.length,
    );

    // Paid out in full: the past show leaves the organizer owed nothing for it.
    const ws = await db.workspace.findFirstOrThrow();
    const payable = await db.ledgerEntry.aggregate({
      where: {
        account: 'organizer_payable',
        workspaceId: ws.id,
        ref: {
          in: orders.flatMap((o) =>
            [o.chargeId, o.refundId, o.transferId].filter(
              (r): r is string => !!r,
            ),
          ),
        },
      },
      _sum: { amountCents: true },
    });
    expect(payable._sum.amountCents).toBe(0);

    const recon = await db.reconRun.findFirstOrThrow({
      orderBy: { startedAt: 'desc' },
    });
    expect(recon.ok).toBe(true);
  });

  it('says the demo is already seeded when it is complete, and adds nothing', async () => {
    const show = await open();
    const before = await sold(show.id);
    const rows = await counts();
    const res = await seeding.get(Seeder).run();
    expect(res).toEqual({ state: 'complete', sold: before });
    expect(await counts()).toEqual(rows);
    expect(await sold(show.id)).toBe(before);
  });

  it('finishes a half-sold demo instead of calling it seeded', async () => {
    // What a first deploy leaves behind when the bots lose the API halfway: the workspace and
    // show exist, the seats do not reach the target.
    const show = await open();
    const keep = await db.seat.findMany({
      where: { showId: show.id, status: 'sold' },
      take: 4,
      select: { id: true },
    });
    await db.ticket.deleteMany({
      where: {
        order: { showId: show.id },
        seatId: { notIn: keep.map((k) => k.id) },
      },
    });
    await db.seat.updateMany({
      where: { showId: show.id, id: { notIn: keep.map((k) => k.id) } },
      data: { status: 'free' },
    });
    expect(await sold(show.id)).toBe(4);

    const res = await seeding.get(Seeder).run();
    expect(res.state).toBe('resumed');
    expect(await sold(show.id)).toBeGreaterThanOrEqual(TARGET - 10);
    expect(await db.show.count()).toBe(2);
    expect(await db.workspace.count()).toBe(1);
  }, 240_000);

  it('rolls the show over: ends the old one and opens the next with the same template', async () => {
    const old = await open();
    await worker.get(RolloverJob).run(new Date());

    const ended = await db.show.findUniqueOrThrow({ where: { id: old.id } });
    expect(ended.endedAt).not.toBeNull();
    // A past seeded show pays out like any other, three hours after it started.
    expect(ended.payoutAt).toEqual(
      new Date(ended.startsAt.getTime() + 3 * HOUR),
    );
    const fresh = await open();
    expect(fresh.id).not.toBe(old.id);
    expect(fresh.workspaceId).toBe(old.workspaceId);
    expect(fresh.venueId).toBe(old.venueId);
    expect(await db.show.count()).toBe(3);
    expect(fresh.payoutAt).toBeNull();
    expect(await db.seat.count({ where: { showId: fresh.id } })).toBe(500);
    const n = await sold(fresh.id);
    expect(n).toBeGreaterThanOrEqual(TARGET - 10);
    expect(n).toBeLessThanOrEqual(TARGET + 5);
    await expectSettledAndSimulated();
    expect(await (await fetch(`${API}/shows/demo`)).json()).toEqual({
      id: fresh.id,
    });
  }, 240_000);

  it('leaves the show alone when this week already had its rollover', async () => {
    const current = await open();
    const seats = await sold(current.id);
    await worker.get(RolloverJob).catchUp(current.onSaleAt);
    expect((await open()).id).toBe(current.id);
    expect(await sold(current.id)).toBe(seats);
    expect(await db.show.count()).toBe(3);
  });

  it('makes up a missed rollover once, even when the API comes back after the worker', async () => {
    const job = worker.get(RolloverJob);
    const old = await open();
    // Still two days to go, so only the missed Monday gives it away.
    await db.show.update({
      where: { id: old.id },
      data: {
        onSaleAt: new Date(Date.now() - 8 * 24 * HOUR),
        startsAt: new Date(Date.now() + 48 * HOUR),
      },
    });
    process.env.PUBLIC_API_URL = 'http://127.0.0.1:9';
    try {
      await expect(job.catchUp(new Date())).rejects.toThrow(/no bot bought/);
    } finally {
      process.env.PUBLIC_API_URL = API;
    }
    const fresh = await open();
    expect(fresh.id).not.toBe(old.id);
    expect(await sold(fresh.id)).toBe(0);

    await job.catchUp(new Date());
    expect((await open()).id).toBe(fresh.id);
    expect(await db.show.count()).toBe(4);
    expect(await sold(fresh.id)).toBeGreaterThanOrEqual(TARGET - 10);
  }, 240_000);

  it('answers 404 on /shows/demo once every show has ended', async () => {
    await db.show.updateMany({ data: { endedAt: new Date() } });
    expect((await fetch(`${API}/shows/demo`)).status).toBe(404);
  });

  it('POST /ops/rollover needs the admin cookie, then enqueues and answers 202', async () => {
    const queue = makeQueue(QUEUES.rollover);
    try {
      const anon = await fetch(`${API}/ops/rollover`, { method: 'POST' });
      expect(anon.status).toBe(401);
      expect(await queue.getWaitingCount()).toBe(0);

      const login = await fetch(`${API}/ops/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: TEST_ADMIN_PASSWORD }),
      });
      const cookie = login.headers.get('set-cookie')!.split(';')[0];
      const res = await fetch(`${API}/ops/rollover`, {
        method: 'POST',
        headers: { cookie },
      });
      expect(res.status).toBe(202);
      const { jobId } = (await res.json()) as { jobId: string };
      const job = await queue.getJob(jobId);
      expect(job).toBeDefined();
      await job!.remove();
    } finally {
      await queue.close();
    }
  });

  it('registers the weekly job, Monday 03:00 UTC, and catches up on start', async () => {
    const before = await db.show.count();
    await worker.get(RolloverSchedule).start();
    const queue = makeQueue(QUEUES.rollover);
    try {
      const schedulers = await queue.getJobSchedulers();
      expect(schedulers).toHaveLength(1);
      expect(schedulers[0]).toMatchObject({ pattern: '0 3 * * 1', tz: 'UTC' });
      // Every show has ended by now, so the start has one to make.
      const end = Date.now() + 200_000;
      while ((await queue.getCompletedCount()) < 1) {
        if (Date.now() > end) throw new Error('no catch-up ran');
        await new Promise((r) => setTimeout(r, 250));
      }
      expect(await db.show.count()).toBe(before + 1);
      expect(await sold((await open()).id)).toBeGreaterThanOrEqual(TARGET - 10);
    } finally {
      await queue.close();
    }
  }, 240_000);
});
