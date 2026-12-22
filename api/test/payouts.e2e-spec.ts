/* eslint-disable @typescript-eslint/no-unsafe-member-access -- response bodies are read as loose JSON */
import { createHash, randomBytes } from 'node:crypto';
import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import {
  PrismaClient,
  type Order,
  type Provider,
  type Role,
} from '@prisma/client';
import Redis from 'ioredis';
import request from 'supertest';
import { FixedClock } from '../src/clock';
import { LedgerService } from '../src/ledger/ledger.service';
import { PayoutJob } from '../src/money/payout.job';
import { PayoutsService } from '../src/money/payouts.service';
import { RefundsService } from '../src/money/refunds.service';
import {
  TransferRefused,
  type PaymentProvider,
} from '../src/pay/payment-provider';
import { PaymentProviders } from '../src/pay/payment-providers.service';
import { StubProvider } from '../src/pay/stub.provider';
import { ShowsService } from '../src/shows/shows.service';
import { tenantContext } from '../src/tenancy/tenant-context';
import { TicketsService } from '../src/tickets/tickets.service';
import { bootApi, bootWorker, flushRedis, resetDb } from './helpers';

const MIN = 60_000;
const HOUR = 60 * MIN;
const sha = (t: string) => createHash('sha256').update(t).digest('hex');

describe('payouts after the show', () => {
  const clock = new FixedClock();
  let app: INestApplication;
  let worker: INestApplication;
  let db: PrismaClient;
  let redis: Redis;
  let wsId: string;
  let venueId: string;
  let owner: string;
  let boxOffice: string;
  let n = 0;

  const http = () => request(app.getHttpServer() as Server);
  const panel = (showId: string, cookie = owner) =>
    http().get(`/org/shows/${showId}/payout`).set('Cookie', cookie);
  const reload = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
  const ledgerTxns = async (ref: string) =>
    new Set(
      (await db.ledgerEntry.findMany({ where: { ref } })).map((r) => r.txnId),
    ).size;
  const tick = () => worker.get(PayoutJob).tick();
  const later = () => new Date(clock.now().getTime() + HOUR);
  // Past every payoutAt this file moves the clock to, so these orders never pay.
  const far = () => new Date(clock.now().getTime() + 30 * 24 * HOUR);

  async function member(role: Role, ws = wsId) {
    const token = randomBytes(32).toString('base64url');
    await db.invite.create({
      data: {
        workspaceId: ws,
        role,
        tokenHash: sha(token),
        expiresAt: new Date(Date.now() + HOUR),
      },
    });
    const res = await http().post('/org/join').send({ token }).expect(201);
    return String((res.headers['set-cookie'] as unknown as string[])[0]).split(
      ';',
    )[0];
  }

  async function workspace(slug: string, accountStatus = 'none') {
    const ws = await db.workspace.create({
      data: {
        slug,
        name: slug,
        isSeeded: false,
        accountStatus,
        stripeAccountId: accountStatus === 'none' ? null : `acct_test_${slug}`,
      },
    });
    const venue = await db.venue.create({
      data: { workspaceId: ws.id, template: 'theatre500', name: 'Hall' },
    });
    return { id: ws.id, venueId: venue.id };
  }

  async function newShow(payoutAt: Date, ws = wsId, venue = venueId) {
    return (
      await app.get(ShowsService).createShow({
        workspaceId: ws,
        venueId: venue,
        title: 'Evening',
        startsAt: new Date(payoutAt.getTime() - 3 * HOUR),
        onSaleAt: new Date('2026-11-01T10:00:00Z'),
        mode: 'real',
        kind: 'onsale',
        payoutAt,
      })
    ).id;
  }

  // A captured sale written straight to the database. With `capture` it also posts the
  // capture so the organizer's balance starts at minus their share.
  async function sell(
    showId: string,
    opts: { provider?: Provider; capture?: boolean } = {},
  ): Promise<Order> {
    const provider = opts.provider ?? 'stub';
    const show = await db.show.findUniqueOrThrow({ where: { id: showId } });
    const fan = await db.fan.create({
      data: { displayName: `Guest ${4000 + n}`, ipHash: 'x', isBot: false },
    });
    const seats = await db.seat.findMany({
      where: { showId, status: 'free' },
      orderBy: { label: 'asc' },
      take: 2,
    });
    const seatIds = seats.map((s) => s.id);
    const hold = await db.hold.create({
      data: { showId, fanId: fan.id, seatIds, provider, status: 'sold' },
    });
    await db.seat.updateMany({
      where: { id: { in: seatIds } },
      data: { status: 'sold', holdId: hold.id },
    });
    const totalCents = seats.reduce((s, x) => s + x.priceCents, 0);
    const order = await db.order.create({
      data: {
        workspaceId: show.workspaceId,
        showId,
        fanId: fan.id,
        holdId: hold.id,
        totalCents,
        platformFeeCents: Math.round(totalCents * 0.04),
        payment: 'captured',
        chargeId: `ch_${provider}_payout_${n++}`,
        isSimulated: provider === 'stub',
        lines: {
          create: seats.map((s) => ({
            seatId: s.id,
            grossCents: s.priceCents,
            vatBps: 700,
            vatCents: 0,
            netCents: s.priceCents,
          })),
        },
      },
    });
    await db.$transaction(async (tx) => {
      await app.get(TicketsService).issue(tx, order.id, seats);
      if (!opts.capture) return;
      const ledger = app.get(LedgerService);
      await ledger.post(tx, {
        ref: order.chargeId!,
        isSimulated: order.isSimulated,
        lines: ledger.captureLines({
          grossCents: order.totalCents,
          platformFeeCents: order.platformFeeCents,
          stripeFeeCents: 0,
          workspaceId: order.workspaceId,
          sim: order.isSimulated,
        }),
      });
    });
    return order;
  }

  beforeAll(async () => {
    process.env.STUB_WEBHOOK_SECRET ||= 'whsec_e2e_only';
    await resetDb();
    await flushRedis();
    app = await bootApi({ clock });
    worker = await bootWorker(clock);
    db = new PrismaClient();
    redis = new Redis(process.env.REDIS_URL!);
    ({ id: wsId, venueId } = await workspace('payouts-ws'));
    owner = await member('owner');
    boxOffice = await member('box_office');
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await redis.quit();
    await db.$disconnect();
    await worker.close();
    await app.close();
  });

  it('box_office cannot read the payout panel: 403', async () => {
    const showId = await newShow(far());
    const res = await panel(showId, boxOffice).expect(403);
    expect(res.body.code).toBe('role_forbidden');
  });

  it('an unknown show is 404', async () => {
    await panel('nope').expect(404);
  });

  it('before payoutAt nothing is sent and the panel shows the orders pending', async () => {
    const payoutAt = far();
    const showId = await newShow(payoutAt);
    const a = await sell(showId);
    await sell(showId);
    const spy = jest.spyOn(worker.get(StubProvider), 'transfer');
    await tick();
    expect(spy).not.toHaveBeenCalled();
    expect((await reload(a.id)).payoutState).toBe('none');
    const res = await panel(showId).expect(200);
    expect(res.body).toEqual({
      payoutAt: payoutAt.toISOString(),
      accountStatus: 'none',
      orders: { pending: 2, sent: 0, refunded: 0 },
      sentCents: 0,
    });
  });

  // Every test from here on posts ledger rows.

  it('at payoutAt each eligible order gets one transfer of total − fee; a refunded order gets none', async () => {
    const payoutAt = later();
    const showId = await newShow(payoutAt);
    const paid = [await sell(showId), await sell(showId)];
    const refunded = await sell(showId);
    await http()
      .post(`/org/orders/${refunded.id}/refund`)
      .set('Cookie', owner)
      .expect(200);

    clock.set(payoutAt);
    const spy = jest.spyOn(worker.get(StubProvider), 'transfer');
    await tick();

    expect(spy).toHaveBeenCalledTimes(2);
    for (const o of paid) {
      const share = o.totalCents - o.platformFeeCents;
      expect(spy).toHaveBeenCalledWith({
        amountCents: share,
        chargeId: o.chargeId,
        destination: null,
        transferGroup: `show:${showId}`,
        idempotencyKey: `transfer:order:${o.id}`,
      });
      const after = await reload(o.id);
      expect(after.payoutState).toBe('done');
      expect(after.transferId).toMatch(/^sim_tr_/);
      expect(after.paidOutAt).toEqual(clock.now());
      expect(await ledgerTxns(after.transferId!)).toBe(1);
      const lines = await db.ledgerEntry.findMany({
        where: { ref: after.transferId! },
      });
      const by = Object.fromEntries(lines.map((l) => [l.account, l]));
      expect(Object.keys(by).sort()).toEqual([
        'organizer_payable',
        'sim_psp_balance',
      ]);
      expect(by.organizer_payable.amountCents).toBe(share);
      expect(by.organizer_payable.workspaceId).toBe(wsId);
      expect(by.sim_psp_balance.amountCents).toBe(-share);
      expect(lines.every((l) => l.isSimulated)).toBe(true);
      const audit = await db.auditLog.findMany({
        where: { action: 'payout', entityId: o.id },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        workspaceId: wsId,
        actor: 'system',
        role: 'system',
        entity: 'order',
      });
    }
    const r = await reload(refunded.id);
    expect(r.payoutState).toBe('none');
    expect(r.transferId).toBeNull();

    // The next tick finds nothing left to pay.
    await tick();
    expect(spy).toHaveBeenCalledTimes(2);

    const res = await panel(showId).expect(200);
    expect(res.body).toEqual({
      payoutAt: payoutAt.toISOString(),
      accountStatus: 'none',
      orders: { pending: 0, sent: 2, refunded: 1 },
      // Only real money counts as sent.
      sentCents: paid
        .filter((o) => !o.isSimulated)
        .reduce((s, o) => s + o.totalCents - o.platformFeeCents, 0),
    });

    const again = await http()
      .post(`/org/orders/${paid[0].id}/refund`)
      .set('Cookie', owner)
      .expect(409);
    expect(again.body.code).toBe('refunds_closed_payout_sent');
    expect((await reload(paid[0].id)).refundState).toBe('none');
  });

  it('a restricted or stuck account holds back real orders; sim orders still pay', async () => {
    const ws = await workspace('payouts-restricted', 'restricted');
    const payoutAt = clock.now();
    const showId = await newShow(payoutAt, ws.id, ws.venueId);
    const sim = await sell(showId);
    const real = await sell(showId, { provider: 'stripe' });

    const fakeStripe = {
      transfer: jest.fn(() => Promise.resolve({ transferId: `tr_fake_${n}` })),
    };
    const providers = worker.get(PaymentProviders);
    const stub = worker.get(StubProvider);
    jest
      .spyOn(providers, 'providerFor')
      .mockImplementation((p) =>
        p === 'stub' ? stub : (fakeStripe as unknown as PaymentProvider),
      );

    await tick();
    expect((await reload(sim.id)).payoutState).toBe('done');
    expect((await reload(real.id)).payoutState).toBe('none');
    expect(fakeStripe.transfer).not.toHaveBeenCalled();

    await db.workspace.update({
      where: { id: ws.id },
      data: { accountStatus: 'stuck' },
    });
    await tick();
    expect((await reload(real.id)).payoutState).toBe('none');

    await db.workspace.update({
      where: { id: ws.id },
      data: { accountStatus: 'active' },
    });
    await tick();
    expect(fakeStripe.transfer).toHaveBeenCalledTimes(1);
    expect(fakeStripe.transfer).toHaveBeenCalledWith({
      amountCents: real.totalCents - real.platformFeeCents,
      chargeId: real.chargeId,
      destination: 'acct_test_payouts-restricted',
      transferGroup: `show:${showId}`,
      idempotencyKey: `transfer:order:${real.id}`,
    });
    const after = await reload(real.id);
    expect(after.payoutState).toBe('done');
    const lines = await db.ledgerEntry.findMany({
      where: { ref: after.transferId! },
    });
    expect(lines.map((l) => l.account).sort()).toEqual([
      'organizer_payable',
      'stripe_balance',
    ]);
    expect(lines.every((l) => !l.isSimulated)).toBe(true);
  });

  it('a transfer call that errors is retried after 2 min with the same key', async () => {
    const showId = await newShow(clock.now());
    const order = await sell(showId);
    const stub = worker.get(StubProvider);
    // Fails before the stub makes the transfer, so the retry finds nothing and sends.
    const spy = jest
      .spyOn(stub, 'transfer')
      .mockRejectedValueOnce(new Error('socket hang up'));

    await tick();
    expect(spy).toHaveBeenCalledTimes(1);
    const first = await reload(order.id);
    expect(first.payoutState).toBe('sending');
    // A network error may hide a transfer that went through, so it is no refusal.
    expect(first.payoutRefusals).toBe(0);
    // Refunds stay closed while the transfer may already exist.
    const res = await http()
      .post(`/org/orders/${order.id}/refund`)
      .set('Cookie', owner)
      .expect(409);
    expect(res.body.code).toBe('refunds_closed_payout_sent');

    // A fresh claim may still be in flight, so the next tick leaves it alone.
    await tick();
    expect(spy).toHaveBeenCalledTimes(1);

    clock.advance(2 * MIN + 1);
    await tick();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls.map((c) => c[0].idempotencyKey)).toEqual([
      `transfer:order:${order.id}`,
      `transfer:order:${order.id}`,
    ]);
    const after = await reload(order.id);
    expect(after.payoutState).toBe('done');
    expect(after.paidOutAt).toEqual(clock.now());
    expect(await ledgerTxns(after.transferId!)).toBe(1);
    expect(
      await db.auditLog.count({
        where: { action: 'payout', entityId: order.id },
      }),
    ).toBe(1);

    await tick();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('a transfer that went through but was never recorded is found, not sent again, after the key expired', async () => {
    const showId = await newShow(clock.now());
    const order = await sell(showId);
    const stub = worker.get(StubProvider);
    const real = stub.transfer.bind(stub);
    let made = '';
    const spy = jest
      .spyOn(stub, 'transfer')
      .mockImplementationOnce(async (a) => {
        ({ transferId: made } = await real(a));
        throw new Error('socket hang up');
      });
    const calls = () =>
      spy.mock.calls.filter((c) => c[0].chargeId === order.chargeId).length;

    await tick();
    expect(calls()).toBe(1);
    expect((await reload(order.id)).payoutState).toBe('sending');

    // Past the 24 h window the same key no longer dedupes: a send makes a new transfer.
    clock.advance(25 * HOUR);
    spy.mockImplementation(() =>
      Promise.resolve({ transferId: `sim_tr_again_${n++}` }),
    );
    await tick();
    expect(calls()).toBe(1);
    const after = await reload(order.id);
    expect(after.payoutState).toBe('done');
    expect(after.transferId).toBe(made);
    expect(await ledgerTxns(made)).toBe(1);
    expect(
      await db.auditLog.count({
        where: { action: 'payout', entityId: order.id },
      }),
    ).toBe(1);
  });

  it('a transfer Stripe keeps refusing fails after 5 tries and the order can be refunded', async () => {
    const ws = await workspace('payouts-refused');
    const cookie = await member('owner', ws.id);
    const showId = await newShow(clock.now(), ws.id, ws.venueId);
    const order = await sell(showId, { capture: true });
    const spy = jest
      .spyOn(worker.get(StubProvider), 'transfer')
      .mockRejectedValue(new TransferRefused('balance_insufficient'));
    const calls = () =>
      spy.mock.calls.filter((c) => c[0].chargeId === order.chargeId).length;
    const entries = () =>
      db.ledgerEntry.count({ where: { workspaceId: ws.id } });
    const before = await entries();

    await tick();
    for (let i = 0; i < 3; i++) {
      clock.advance(2 * MIN + 1);
      await tick();
    }
    expect(calls()).toBe(4);
    let now = await reload(order.id);
    expect(now.payoutState).toBe('sending');
    expect(now.payoutRefusals).toBe(4);

    clock.advance(2 * MIN + 1);
    await tick();
    expect(calls()).toBe(5);
    now = await reload(order.id);
    expect(now.payoutState).toBe('failed');
    expect(now.paidOutAt).toBeNull();
    expect(now.transferId).toBeNull();
    expect(
      await db.auditLog.count({
        where: { action: 'payout_failed', entityId: order.id },
      }),
    ).toBe(1);
    expect(await entries()).toBe(before);

    clock.advance(2 * MIN + 1);
    await tick();
    expect(calls()).toBe(5);

    await http()
      .post(`/org/orders/${order.id}/refund`)
      .set('Cookie', cookie)
      .expect(200);
    const refunded = await reload(order.id);
    expect(refunded.refundState).toBe('done');
    expect(refunded.payoutState).toBe('failed');
  });

  it('refund vs payout race, 50 rounds: each order ends refunded or paid out, never both', async () => {
    const ws = await workspace('payouts-race');
    await member('owner', ws.id);
    const { id: memberId } = await db.member.findFirstOrThrow({
      where: { workspaceId: ws.id },
    });
    const showId = await newShow(clock.now(), ws.id, ws.venueId);
    const refunds = app.get(RefundsService);
    const payouts = worker.get(PayoutsService);
    const org = {
      memberId,
      workspaceId: ws.id,
      role: 'owner' as const,
      effectiveRole: 'owner' as const,
      viewAs: null,
      isAdmin: false,
    };
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const outcomes = { refunded: 0, paid: 0 };

    for (let i = 0; i < 50; i++) {
      const order = await sell(showId, { capture: true });
      await redis.del(`lim:refund:ws:${ws.id}`);
      // The refund reads the order and the rate limit before its claim, so the payout
      // would always win. Starting it 0-9 ms late lets each side win some rounds.
      await Promise.allSettled([
        tenantContext.run({ workspaceId: ws.id }, () =>
          refunds.refund(org, order.id),
        ),
        wait(i % 10).then(() => payouts.pay(order.id)),
      ]);
      const after = await reload(order.id);
      const refunded = after.refundState === 'done';
      const paid = after.payoutState === 'done';
      expect(refunded !== paid).toBe(true);
      expect(refunded ? after.payoutState : after.refundState).toBe('none');
      outcomes[refunded ? 'refunded' : 'paid']++;
    }

    // Every posting balances, and capture plus exactly one of refund or payout leaves
    // the organizer owed nothing (both would leave +share, neither -share).
    const txns = await db.ledgerEntry.groupBy({
      by: ['txnId'],
      _sum: { amountCents: true },
    });
    expect(txns.every((t) => t._sum.amountCents === 0)).toBe(true);
    const payable = await db.ledgerEntry.aggregate({
      where: { account: 'organizer_payable', workspaceId: ws.id },
      _sum: { amountCents: true },
    });
    expect(payable._sum.amountCents).toBe(0);
    const total = await db.ledgerEntry.aggregate({
      _sum: { amountCents: true },
    });
    expect(total._sum.amountCents).toBe(0);
    expect(outcomes.refunded).toBeGreaterThan(0);
    expect(outcomes.paid).toBeGreaterThan(0);
  }, 120_000);
});
