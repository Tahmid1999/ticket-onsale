import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { SweepJob, SweepSchedule } from '../src/holds/sweep.job';
import { CaptureJob } from '../src/pay/capture.job';
import { PayWorkers } from '../src/pay/pay-workers';
import { StubProvider } from '../src/pay/stub.provider';
import { StubTickerSchedule } from '../src/pay/stub-ticker.job';
import { WebhookJob } from '../src/pay/webhook.job';
import { AdmissionService } from '../src/queue/admission.service';
import { AdmitSchedule } from '../src/queue/admit.job';
import { BotsWorker } from '../src/race/bots.job';
import { NaiveService } from '../src/race/naive.service';
import { RaceCleanupJob } from '../src/race/race-cleanup.job';
import { RaceService, VIEW_KEY } from '../src/race/race.service';
import { SeatEvents } from '../src/seats/seat-events';
import { bootApi, bootWorker, flushRedis, resetDb } from './helpers';
import { type Fan, PayWorld } from './pay-world';

type Store = 'naive' | 'real';

async function balancedTxns(db: PrismaClient) {
  const rows = await db.ledgerEntry.findMany();
  const txns = new Map<string, number>();
  for (const r of rows)
    txns.set(r.txnId, (txns.get(r.txnId) ?? 0) + r.amountCents);
  for (const sum of txns.values()) expect(sum).toBe(0);
  return { rows, txns };
}

describe('the two race stores, forced interleavings', () => {
  const w = new PayWorld();
  const naive = () => w.api.get(NaiveService);
  const counters = (showId: string) => w.api.get(RaceService).counters(showId);
  const doubled = (showId: string) => w.api.get(RaceService).doubled(showId);
  const sweep = () => w.get(SweepJob).tick();

  beforeAll(() => w.start());
  afterAll(() => w.stop());
  afterEach(() => {
    naive().beforeWrite = () => Promise.resolve();
  });

  async function hold(store: Store, f: Fan, showId: string, seatIds: string[]) {
    const pass = w.api.get(AdmissionService).sign(f.id, showId);
    const path =
      store === 'naive'
        ? `/naive/shows/${showId}/holds`
        : `/shows/${showId}/holds`;
    const res = await w.call(
      'POST',
      path,
      f,
      { 'x-admission': pass },
      { seatIds },
    );
    return {
      status: res.status,
      body: (await res.json()) as { holdId: string; error?: string },
    };
  }

  // The pay response's client secret names the intent, the way Stripe's does.
  async function pay(store: Store, f: Fan, holdId: string) {
    const path =
      store === 'naive' ? `/naive/holds/${holdId}/pay` : `/holds/${holdId}/pay`;
    const res = await w.call('POST', path, f);
    expect(res.status).toBe(201);
    const { clientSecret } = (await res.json()) as { clientSecret: string };
    return clientSecret.split('_secret_')[0];
  }

  const authorize = (pi: string, delayMs: number) =>
    w.get(StubProvider).stubAuthorize(pi, { delayMs, outcome: 'authorize' });

  // Delivers whatever the stub has due: events through the webhook job, and captures for
  // authorized orders, the way the worker would, but one step at a time.
  async function settle() {
    for (let i = 0; i < 3; i++) {
      await w.tick();
      const events = await w.db.stripeEvent.findMany({
        where: { processedAt: null },
        orderBy: { receivedAt: 'asc' },
      });
      for (const ev of events) await w.get(WebhookJob).run(ev.id);
      const orders = await w.db.order.findMany({
        where: { payment: 'authorized' },
      });
      for (const o of orders) await w.get(CaptureJob).run(o.id);
    }
  }

  async function buy(store: Store, f: Fan, showId: string, seatId: string) {
    const h = await hold(store, f, showId, [seatId]);
    expect(h.status).toBe(201);
    const pi = await pay(store, f, h.body.holdId);
    await authorize(pi, 1000);
    w.clock.advance(1000);
    await settle();
    return pi;
  }

  describe('flaw 1, read-check-write', () => {
    it('naive: two holds that both read the seat free both get it, and both fans get a ticket', async () => {
      const { show, byLabel } = await w.show('naive', { kind: 'race' });
      const seat = byLabel('C-1-01').id;
      const [a, b] = [await w.fan(), await w.fan()];
      let reached!: () => void;
      let open!: () => void;
      const atBarrier = new Promise<void>((r) => (reached = r));
      const gate = new Promise<void>((r) => (open = r));
      naive().beforeWrite = async () => {
        naive().beforeWrite = () => Promise.resolve();
        reached();
        await gate;
      };

      // B reads the seat free and parks before its write; A reads it free too and writes;
      // then B's write lands on top. Both holds stand, B owns the seat row.
      const bHold = hold('naive', b, show.id, [seat]);
      await atBarrier;
      const aRes = await hold('naive', a, show.id, [seat]);
      expect(aRes.status).toBe(201);
      open();
      const bRes = await bHold;
      expect(bRes.status).toBe(201);
      expect(
        (await w.db.seat.findUniqueOrThrow({ where: { id: seat } })).holdId,
      ).toBe(bRes.body.holdId);

      // A pays first: its hold was never released, so it sells the seat B's write took.
      for (const [f, h] of [
        [a, aRes.body.holdId],
        [b, bRes.body.holdId],
      ] as const) {
        const pi = await pay('naive', f, h);
        await authorize(pi, 1000);
        w.clock.advance(1000);
        await settle();
      }

      const tickets = await w.db.naiveTicket.findMany({
        where: { seatId: seat },
      });
      expect(tickets.map((t) => t.fanId).sort()).toEqual([a.id, b.id].sort());
      expect(await w.db.ticket.count()).toBe(0);
      expect(await counters(show.id)).toEqual({
        sold: 2,
        seats: 1,
        oversold: 1,
        chargedForLostSeat: 0,
      });
      // The race page marks this seat x2 on the naive hall.
      expect(await doubled(show.id)).toEqual([[seat, 2]]);
      const { txns } = await balancedTxns(w.db);
      expect(txns.size).toBe(2);
    });

    it('real store, same script: the late fan is refused, so 0 oversold and 0 charged', async () => {
      const { show, byLabel } = await w.show('real', { kind: 'race' });
      const seat = byLabel('C-1-01').id;
      const [a, b] = [await w.fan(true), await w.fan(true)];
      // B sees the seat free on its map before A buys it. The real hold has no separate
      // read to park between: the check and the write are one UPDATE.
      const map = (await (
        await w.call('GET', `/shows/${show.id}/seats`)
      ).json()) as {
        seats: [string, string, string][];
      };
      expect(map.seats.find((s) => s[0] === seat)![2]).toBe('free');
      await buy('real', a, show.id, seat);

      const late = await hold('real', b, show.id, [seat]);
      expect(late.status).toBe(409);
      expect(late.body.error).toBe('taken');
      expect(await w.db.ticket.count({ where: { seatId: seat } })).toBe(1);
      expect(await counters(show.id)).toEqual({
        sold: 1,
        seats: 1,
        oversold: 0,
        chargedForLostSeat: 0,
      });
      await balancedTxns(w.db);
    });
  });

  describe('flaw 2, timer hold with an immediate charge', () => {
    it('naive: a hold the timer released still sells a seat nobody else took', async () => {
      const { show, byLabel } = await w.show('naive', { kind: 'race' });
      const seat = byLabel('C-1-03').id;
      const a = await w.fan();
      const t0 = w.clock.now().getTime();
      const aHold = await hold('naive', a, show.id, [seat]);
      const aPi = await pay('naive', a, aHold.body.holdId);
      await authorize(aPi, 30_000);
      w.clock.set(new Date(t0 + 20_000));
      await sweep();
      expect(
        (
          await w.db.hold.findUniqueOrThrow({
            where: { id: aHold.body.holdId },
          })
        ).status,
      ).toBe('released');
      w.clock.set(new Date(t0 + 30_000));
      await settle();
      expect(await w.db.naiveTicket.count({ where: { seatId: seat } })).toBe(1);
      expect(await counters(show.id)).toEqual({
        sold: 1,
        seats: 1,
        oversold: 0,
        chargedForLostSeat: 0,
      });
    });

    it('naive: a 30 s bank screen outlasts the 20 s hold, the seat goes to another fan, and the first fan is still charged', async () => {
      const { show, byLabel } = await w.show('naive', { kind: 'race' });
      expect(show.holdMs).toBe(20_000);
      const seat = byLabel('C-1-02').id;
      const [a, b] = [await w.fan(), await w.fan()];
      const t0 = w.clock.now().getTime();

      const aHold = await hold('naive', a, show.id, [seat]);
      expect(aHold.status).toBe(201);
      const aPi = await pay('naive', a, aHold.body.holdId);
      await authorize(aPi, 30_000);

      w.clock.set(new Date(t0 + 20_000));
      await sweep();
      expect(
        (await w.db.seat.findUniqueOrThrow({ where: { id: seat } })).status,
      ).toBe('free');
      w.clock.set(new Date(t0 + 21_000));
      await buy('naive', b, show.id, seat);

      w.clock.set(new Date(t0 + 30_000));
      await settle();
      expect(
        (await w.db.stubIntent.findUniqueOrThrow({ where: { id: aPi } }))
          .status,
      ).toBe('succeeded');
      const tickets = await w.db.naiveTicket.findMany({
        where: { seatId: seat },
      });
      expect(tickets.map((t) => t.fanId)).toEqual([b.id]);
      expect(await counters(show.id)).toEqual({
        sold: 1,
        seats: 1,
        oversold: 0,
        chargedForLostSeat: 1,
      });
      // The charge stands, so it is in the ledger.
      const charge = await w.db.ledgerEntry.findMany({
        where: { ref: `ch_stub_${aPi.slice(8)}` },
      });
      expect(charge).toHaveLength(4);
      await balancedTxns(w.db);
    });

    it('real store, same script: the seat stays paying through the slow bank screen, so 0 oversold and 0 charged', async () => {
      const { show, byLabel } = await w.show('real', { kind: 'race' });
      const seat = byLabel('C-1-02').id;
      const [a, b] = [await w.fan(true), await w.fan(true)];
      const t0 = w.clock.now().getTime();

      const aHold = await hold('real', a, show.id, [seat]);
      expect(aHold.status).toBe(201);
      const aPi = await pay('real', a, aHold.body.holdId);
      await authorize(aPi, 30_000);

      w.clock.set(new Date(t0 + 20_000));
      await sweep();
      expect(
        (await w.db.seat.findUniqueOrThrow({ where: { id: seat } })).status,
      ).toBe('paying');
      w.clock.set(new Date(t0 + 21_000));
      const late = await hold('real', b, show.id, [seat]);
      expect(late.status).toBe(409);

      w.clock.set(new Date(t0 + 30_000));
      await settle();
      const tickets = await w.db.ticket.findMany({
        where: { seatId: seat },
        include: { order: true },
      });
      expect(tickets).toHaveLength(1);
      expect(tickets[0].order).toMatchObject({
        fanId: a.id,
        payment: 'captured',
      });
      expect(await counters(show.id)).toEqual({
        sold: 1,
        seats: 1,
        oversold: 0,
        chargedForLostSeat: 0,
      });
      await balancedTxns(w.db);
    });
  });

  // The sweeper picks a hold by its held seats; a naive write can take them all before the
  // release runs, which then marks an empty list.
  it('lets a seat transaction mark no seats', async () => {
    const { show } = await w.show('naive', { kind: 'race' });
    await expect(
      w.get(SeatEvents).run((_tx, mark) => mark(show.id, [])),
    ).resolves.toBeUndefined();
  });

  it('keeps each store on its own routes', async () => {
    const naiveShow = (await w.show('naive', { kind: 'race' })).show;
    const realShow = await w.show('real', { kind: 'race' });
    const f = await w.fan(true);
    const seat = realShow.seats[0].id;
    expect((await hold('naive', f, realShow.show.id, [seat])).status).toBe(404);
    const naiveSeat = (
      await w.db.seat.findFirstOrThrow({ where: { showId: naiveShow.id } })
    ).id;
    expect((await hold('real', f, naiveShow.id, [naiveSeat])).status).toBe(404);
    const real = await hold('real', f, realShow.show.id, [seat]);
    expect(real.status).toBe(201);
    expect(
      (await w.call('POST', `/naive/holds/${real.body.holdId}/pay`, f)).status,
    ).toBe(404);
  });

  it('marks fans made with the bot key as bots and does not count them against the IP limit', async () => {
    for (let i = 0; i < 12; i++) {
      const res = await w.call('POST', '/fans/me', undefined, {
        'x-bot-key': process.env.BOT_KEY!,
      });
      expect(res.status).toBe(201);
      const { id } = (await res.json()) as { id: string };
      expect((await w.db.fan.findUniqueOrThrow({ where: { id } })).isBot).toBe(
        true,
      );
    }
    const wrong = await w.call('POST', '/fans/me', undefined, {
      'x-bot-key': 'nope',
    });
    const { id } = (await wrong.json()) as { id: string };
    expect((await w.db.fan.findUniqueOrThrow({ where: { id } })).isBot).toBe(
      false,
    );
  });

  it('deletes race shows older than 7 days with every row they own and every ledger txn of their charges', async () => {
    const day = 86_400_000;
    // The bots are created at the real time, so the cleanup runs eight days after that.
    const now = new Date(Date.now() + 8 * day);
    const old = new Date(now.getTime() - 8 * day);
    const recent = new Date(now.getTime() - 1 * day);

    const oldNaive = await w.show('naive', { kind: 'race', startsAt: old });
    const oldReal = await w.show('real', { kind: 'race', startsAt: old });
    const newReal = await w.show('real', { kind: 'race', startsAt: recent });
    const onsale = await w.show('real', { startsAt: old });
    const bot = await w.fan(true);
    const liveBot = await w.fan(true);
    const human = await w.fan();

    const oldPis = [
      await buy('naive', bot, oldNaive.show.id, oldNaive.seats[0].id),
      await buy('real', bot, oldReal.show.id, oldReal.seats[0].id),
    ];
    const keptPis = [
      await buy('real', liveBot, newReal.show.id, newReal.seats[0].id),
      await buy('real', human, onsale.show.id, onsale.seats[0].id),
    ];
    const oldIds = [oldNaive.show.id, oldReal.show.id];
    const before = await w.db.ledgerEntry.count({
      where: { ref: { in: keptPis.map((p) => `ch_stub_${p.slice(8)}`) } },
    });
    expect(before).toBe(8);

    await w.get(RaceCleanupJob).run(now);

    expect(await w.db.show.count({ where: { id: { in: oldIds } } })).toBe(0);
    expect(await w.db.seat.count({ where: { showId: { in: oldIds } } })).toBe(
      0,
    );
    expect(await w.db.hold.count({ where: { showId: { in: oldIds } } })).toBe(
      0,
    );
    expect(await w.db.order.count({ where: { showId: { in: oldIds } } })).toBe(
      0,
    );
    expect(
      await w.db.naiveTicket.count({ where: { showId: { in: oldIds } } }),
    ).toBe(0);
    expect(await w.db.stubIntent.count({ where: { id: { in: oldPis } } })).toBe(
      0,
    );
    expect(
      await w.db.stripeEvent.count({ where: { objectId: { in: oldPis } } }),
    ).toBe(0);
    expect(
      await w.db.ledgerEntry.count({
        where: { ref: { in: oldPis.map((p) => `ch_stub_${p.slice(8)}`) } },
      }),
    ).toBe(0);
    expect(await w.db.fan.count({ where: { id: bot.id } })).toBe(0);

    // A recent race and an ordinary show keep everything.
    for (const s of [newReal, onsale]) {
      expect(await w.db.seat.count({ where: { showId: s.show.id } })).toBe(500);
      expect(
        await w.db.ticket.count({ where: { seat: { showId: s.show.id } } }),
      ).toBe(1);
    }
    expect(
      await w.db.stubIntent.count({ where: { id: { in: keptPis } } }),
    ).toBe(2);
    expect(
      await w.db.ledgerEntry.count({
        where: { ref: { in: keptPis.map((p) => `ch_stub_${p.slice(8)}`) } },
      }),
    ).toBe(8);
    expect(await w.db.fan.count({ where: { id: human.id } })).toBe(1);
    const { rows } = await balancedTxns(w.db);
    expect(rows.reduce((n, r) => n + r.amountCents, 0)).toBe(0);
  });

  it('does not count a charge as lost while its ticket is still being written', async () => {
    const { show, byLabel } = await w.show('naive', { kind: 'race' });
    const f = await w.fan();
    const h = await hold('naive', f, show.id, [byLabel('C-1-03').id]);
    expect(h.status).toBe(201);
    const pi = await pay('naive', f, h.body.holdId);
    await authorize(pi, 1000);
    w.clock.advance(1000);
    // The bank has said yes, but the webhook that writes the ticket has not run yet.
    await w.tick();
    expect(
      (await w.db.stubIntent.findUniqueOrThrow({ where: { id: pi } })).status,
    ).toBe('succeeded');
    expect(await counters(show.id)).toEqual({
      sold: 0,
      seats: 0,
      oversold: 0,
      chargedForLostSeat: 0,
    });

    await settle();
    expect(await counters(show.id)).toEqual({
      sold: 1,
      seats: 1,
      oversold: 0,
      chargedForLostSeat: 0,
    });
  });
});

describe('the race, end to end', () => {
  const API = 'http://127.0.0.1:4130';
  const db = new PrismaClient();
  const redis = new Redis(process.env.REDIS_URL!);
  let api: INestApplication;
  let worker: TestingModule;

  type Counters = {
    showId: string;
    sold: number;
    seats: number;
    oversold: number;
    chargedForLostSeat: number;
  };
  type Current = {
    state: 'idle' | 'running' | 'done';
    raceId?: string;
    startedAt?: string;
    stores: { naive: Store; real: Store };
  };
  type Store = Counters & {
    doubled: [string, number][];
    timeline: [number, number, number][];
  };
  const current = async () =>
    (await (await fetch(`${API}/race/current`)).json()) as Current;

  beforeAll(async () => {
    // Test scale: race timings and stub delays at half, 200 bots a side.
    process.env.RACE_TIME_SCALE = '0.5';
    process.env.RACE_BOTS = '200';
    process.env.PUBLIC_API_URL = API;
    process.env.WEBHOOK_URL = `${API}/stripe/webhook`;
    process.env.BOT_KEY ||= 'bot_e2e_only';
    process.env.STUB_WEBHOOK_SECRET ||= 'whsec_e2e_only';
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
  });

  afterAll(async () => {
    await worker.close();
    await api.close();
    await redis.quit();
    await db.$disconnect();
  });

  it('is idle before the first race', async () => {
    expect((await current()).state).toBe('idle');
  });

  it('oversells or charges for lost seats in the naive store and does neither in the real one', async () => {
    const started = Date.now();
    // Two starts at once: the lock lets one through and refuses the other.
    const pair = await Promise.all([
      fetch(`${API}/race`, { method: 'POST' }),
      fetch(`${API}/race`, { method: 'POST' }),
    ]);
    expect(pair.map((r) => r.status).sort()).toEqual([201, 429]);
    const res = pair.find((r) => r.status === 201)!;
    const body = (await res.json()) as {
      raceId: string;
      shows: { naive: string; real: string };
    };
    expect(body.raceId).toBeTruthy();

    // While the bots are out, a start is refused as running before the lock is consulted.
    const again = await fetch(`${API}/race`, { method: 'POST' });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: 'running' });
    expect(await redis.pttl('race:start')).toBeGreaterThan(0);

    const running = await current();
    expect(running.state).toBe('running');
    expect(running.stores.naive.showId).toBe(body.shows.naive);
    expect(running.stores.real.showId).toBe(body.shows.real);

    let done: Current | undefined;
    const end = Date.now() + 150_000;
    while (!done) {
      const c = await current();
      if (c.state === 'done') done = c;
      else if (Date.now() > end) throw new Error('race did not finish');
      else await new Promise((r) => setTimeout(r, 500));
    }
    const wallMs = Date.now() - started;

    const shows = await db.show.findMany({
      where: { id: { in: Object.values(body.shows) } },
    });
    expect(shows.every((s) => s.kind === 'race')).toBe(true);
    expect(shows.find((s) => s.mode === 'naive')!.holdMs).toBe(10_000);
    // The race's admit rate is what keeps a full race within the box; both stores share it.
    expect(shows.map((s) => s.admitPerSecond)).toEqual([15, 15]);

    const { naive, real } = done.stores;
    // Every extra ticket on a seat is one oversold; a seat can be sold three times.
    expect(real.doubled).toEqual([]);
    expect(naive.doubled.reduce((n, [, k]) => n + k - 1, 0)).toBe(
      naive.oversold,
    );
    for (const store of [naive, real]) {
      const tl = store.timeline;
      expect(tl.length).toBeGreaterThan(0);
      expect(tl.length).toBeLessThanOrEqual(121);
      // Seconds from this race's start: a time zone slip would put it hours off.
      expect(tl[0][0]).toBeGreaterThanOrEqual(0);
      expect(tl[tl.length - 1][0]).toBeLessThanOrEqual(wallMs / 1000 + 5);
      for (let i = 0; i < tl.length; i++) {
        expect(tl[i][0] % 5).toBe(0);
        if (i === 0) continue;
        expect(tl[i][0]).toBeGreaterThan(tl[i - 1][0]);
        expect(tl[i][1]).toBeGreaterThanOrEqual(tl[i - 1][1]);
        expect(tl[i][2]).toBeGreaterThanOrEqual(tl[i - 1][2]);
      }
      expect(tl[tl.length - 1].slice(1)).toEqual([store.seats, store.sold]);
    }
    expect(real.sold).toBeGreaterThan(0);
    expect(real.sold).toBeLessThanOrEqual(500);
    expect(real.oversold).toBe(0);
    expect(real.seats).toBe(real.sold);
    // Tickets are seats sold plus seats sold again: the board shows both so the naive
    // store's count is not read as more seats.
    expect(naive.seats).toBe(naive.sold - naive.oversold);
    expect(real.chargedForLostSeat).toBe(0);
    expect(naive.oversold + naive.chargedForLostSeat).toBeGreaterThan(0);

    const { rows } = await balancedTxns(db);
    expect(rows.reduce((n, r) => n + r.amountCents, 0)).toBe(0);
    expect(
      await db.ticket.count({
        where: { order: { payment: { notIn: ['authorized', 'captured'] } } },
      }),
    ).toBe(0);
    expect(await db.fan.count({ where: { isBot: false } })).toBe(0);
    expect(
      await db.ticket.count({ where: { seat: { showId: body.shows.naive } } }),
    ).toBe(0);

    // The board is cached for a second: a cached read equals a fresh computation, and a
    // second read inside the second is served from the cache.
    const svc = api.get(RaceService);
    await redis.del(VIEW_KEY);
    const viewed = await svc.current();
    expect(await redis.pttl(VIEW_KEY)).toBeGreaterThan(0);
    expect(await svc.compute()).toEqual(viewed);
    expect(viewed).toEqual(done);
    await redis.set(
      VIEW_KEY,
      JSON.stringify({ state: 'idle', marker: 1 }),
      'PX',
      1000,
    );
    expect(await current()).toEqual({ state: 'idle', marker: 1 });
    await redis.del(VIEW_KEY);

    // Generous for 200 bots a side at half time; about 33 s on the dev box.
    expect(wallMs).toBeLessThan(150_000);
    // Each naive counter on its own depends on how the bots collide, so it is logged, not
    // asserted; the forced tests prove each flaw.
    process.stdout.write(
      `race ${wallMs} ms: naive oversold ${naive.oversold}, charged ${naive.chargedForLostSeat}, sold ${naive.sold}; real sold ${real.sold}
`,
    );
  }, 200_000);
});
