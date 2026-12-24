/* eslint-disable @typescript-eslint/no-unsafe-member-access -- response bodies are read as loose JSON */
import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient, type Order, type Role } from '@prisma/client';
import Redis from 'ioredis';
import request from 'supertest';
import { FixedClock } from '../src/clock';
import { RefundRepairJob } from '../src/money/refund-repair.job';
import { RefundRefused } from '../src/pay/payment-provider';
import { StubProvider } from '../src/pay/stub.provider';
import { diffKey } from '../src/seats/seat-events';
import { ShowsService } from '../src/shows/shows.service';
import { TicketsService } from '../src/tickets/tickets.service';
import { bootApi, bootWorker, flushRedis, resetDb } from './helpers';

const HOUR = 3_600_000;
const sha = (t: string) => createHash('sha256').update(t).digest('hex');

describe('organizer refunds', () => {
  const clock = new FixedClock();
  let app: INestApplication;
  let worker: INestApplication;
  let db: PrismaClient;
  let redis: Redis;
  let wsId: string;
  let venueId: string;
  let showId: string;
  let manager: string;
  let boxOffice: string;
  let n = 0;

  const http = () => request(app.getHttpServer() as Server);
  const refund = (orderId: string, cookie = manager) =>
    http().post(`/org/orders/${orderId}/refund`).set('Cookie', cookie);
  const reload = (id: string) =>
    db.order.findUniqueOrThrow({ where: { id }, include: { tickets: true } });
  const ledgerTxns = async (ref: string) =>
    new Set(
      (await db.ledgerEntry.findMany({ where: { ref } })).map((r) => r.txnId),
    ).size;

  async function member(role: Role) {
    const token = randomBytes(32).toString('base64url');
    await db.invite.create({
      data: {
        workspaceId: wsId,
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

  async function fan() {
    const f = await db.fan.create({
      data: { displayName: `Guest ${3000 + n++}`, ipHash: 'x', isBot: false },
    });
    const sig = createHmac('sha256', process.env.COOKIE_SECRET!)
      .update(f.id)
      .digest('base64')
      .replace(/=+$/, '');
    return {
      id: f.id,
      cookie: `to_fan=${encodeURIComponent(`s:${f.id}.${sig}`)}`,
    };
  }

  async function newShow(startsAt: Date) {
    return (
      await app.get(ShowsService).createShow({
        workspaceId: wsId,
        venueId,
        title: 'Evening',
        startsAt,
        onSaleAt: new Date('2026-11-01T10:00:00Z'),
        mode: 'real',
        kind: 'onsale',
      })
    ).id;
  }

  // A captured stub sale, written straight to the database.
  async function sell(onShow = showId, fanId?: string): Promise<Order> {
    fanId ??= (await fan()).id;
    const seats = await db.seat.findMany({
      where: { showId: onShow, status: 'free' },
      orderBy: { label: 'asc' },
      take: 2,
    });
    const seatIds = seats.map((s) => s.id);
    const hold = await db.hold.create({
      data: {
        showId: onShow,
        fanId,
        seatIds,
        provider: 'stub',
        status: 'sold',
      },
    });
    await db.seat.updateMany({
      where: { id: { in: seatIds } },
      data: { status: 'sold', holdId: hold.id },
    });
    const totalCents = seats.reduce((s, x) => s + x.priceCents, 0);
    const order = await db.order.create({
      data: {
        workspaceId: wsId,
        showId: onShow,
        fanId,
        holdId: hold.id,
        totalCents,
        platformFeeCents: Math.round(totalCents * 0.04),
        payment: 'captured',
        chargeId: `ch_stub_refund_${n++}`,
        isSimulated: true,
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
    await db.$transaction((tx) =>
      app.get(TicketsService).issue(tx, order.id, seats),
    );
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
    wsId = (
      await db.workspace.create({
        data: { slug: 'refunds-ws', name: 'Refunds', isSeeded: false },
      })
    ).id;
    venueId = (
      await db.venue.create({
        data: { workspaceId: wsId, template: 'theatre500', name: 'Hall' },
      })
    ).id;
    showId = await newShow(new Date('2026-12-20T19:00:00Z'));
    await member('owner');
    manager = await member('manager');
    boxOffice = await member('box_office');
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await redis.quit();
    await db.$disconnect();
    await worker.close();
    await app.close();
  });

  it('box_office cannot refund: 403 and nothing changes', async () => {
    const order = await sell();
    const res = await refund(order.id, boxOffice).expect(403);
    expect(res.body.code).toBe('role_forbidden');
    expect((await reload(order.id)).refundState).toBe('none');
  });

  it('an unknown order is 404', async () => {
    await refund('nope').expect(404);
  });

  it('refunds are closed once the payout is claimed', async () => {
    const order = await sell();
    await db.order.update({
      where: { id: order.id },
      data: { payoutState: 'sending' },
    });
    const res = await refund(order.id).expect(409);
    expect(res.body.code).toBe('refunds_closed_payout_sent');
    expect((await reload(order.id)).refundState).toBe('none');
  });

  it('a definite provider refusal puts the order back and returns 502', async () => {
    const order = await sell();
    jest
      .spyOn(app.get(StubProvider), 'refund')
      .mockRejectedValueOnce(new RefundRefused('charge_disputed'));
    const res = await refund(order.id).expect(502);
    expect(res.body.code).toBe('refund_failed');
    const after = await reload(order.id);
    expect(after.refundState).toBe('none');
    expect(after.refundedAt).toBeNull();
    expect(after.tickets.every((t) => t.revokedAt === null)).toBe(true);
  });

  it('allows 30 refunds per workspace per hour', async () => {
    const order = await sell();
    await redis.set(`lim:refund:ws:${wsId}`, 30, 'PX', HOUR);
    const res = await refund(order.id).expect(429);
    expect(res.body.code).toBe('refund_limit');
    expect((await reload(order.id)).refundState).toBe('none');
    await redis.del(`lim:refund:ws:${wsId}`);
  });

  // Every test from here on posts ledger rows.

  it('refund posts one ledger txn, frees the seats, bumps seatVersion and revokes the tickets', async () => {
    const f = await fan();
    const order = await sell(showId, f.id);
    const seatIds = (
      await db.orderLine.findMany({ where: { orderId: order.id } })
    ).map((l) => l.seatId);
    const v0 = (await db.show.findUniqueOrThrow({ where: { id: showId } }))
      .seatVersion;
    await redis.del(diffKey(showId));
    const mine = () =>
      http().get(`/tickets/mine?show=${showId}`).set('Cookie', f.cookie);
    expect((await mine().expect(200)).body).toHaveLength(2);

    const res = await refund(order.id).expect(200);
    expect(res.body).toMatchObject({ orderId: order.id, refundState: 'done' });

    const after = await reload(order.id);
    expect(after.refundState).toBe('done');
    expect(after.refundId).toMatch(/^sim_re_/);
    expect(after.refundedAt).toEqual(clock.now());
    expect(after.tickets.every((t) => t.revokedAt !== null)).toBe(true);
    expect(await ledgerTxns(after.refundId!)).toBe(1);
    const lines = await db.ledgerEntry.findMany({
      where: { ref: after.refundId! },
    });
    const by = Object.fromEntries(lines.map((l) => [l.account, l]));
    expect(by.sim_psp_balance.amountCents).toBe(-order.totalCents);
    expect(by.organizer_payable.amountCents).toBe(
      order.totalCents - order.platformFeeCents,
    );
    expect(by.organizer_payable.workspaceId).toBe(wsId);
    expect(by.platform_fees.amountCents).toBe(order.platformFeeCents);
    expect(lines.every((l) => l.isSimulated)).toBe(true);

    const seats = await db.seat.findMany({ where: { id: { in: seatIds } } });
    expect(seats.every((s) => s.status === 'free' && !s.holdId)).toBe(true);
    const v1 = (await db.show.findUniqueOrThrow({ where: { id: showId } }))
      .seatVersion;
    expect(v1).toBe(v0 + 1);
    expect((await redis.lrange(diffKey(showId), 0, -1)).sort()).toEqual(
      [...seatIds].sort(),
    );
    expect(
      await db.auditLog.count({
        where: { workspaceId: wsId, action: 'refund', entityId: order.id },
      }),
    ).toBe(1);

    expect((await mine().expect(200)).body).toEqual([]);
  });

  it('a second refund is 409 already_refunded, also when both race', async () => {
    const order = await sell();
    const [a, b] = await Promise.all([refund(order.id), refund(order.id)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((a.status === 409 ? a : b).body.code).toBe('already_refunded');
    const again = await refund(order.id).expect(409);
    expect(again.body.code).toBe('already_refunded');
    const after = await reload(order.id);
    expect(await ledgerTxns(after.refundId!)).toBe(1);
  });

  it('after the show starts the seats stay sold but the money is refunded', async () => {
    const started = await newShow(new Date('2026-12-01T09:00:00Z'));
    const order = await sell(started);
    const v0 = (await db.show.findUniqueOrThrow({ where: { id: started } }))
      .seatVersion;
    await refund(order.id).expect(200);
    const after = await reload(order.id);
    expect(after.refundState).toBe('done');
    expect(await ledgerTxns(after.refundId!)).toBe(1);
    expect(after.tickets.every((t) => t.revokedAt !== null)).toBe(true);
    expect(
      await db.seat.count({ where: { showId: started, status: 'sold' } }),
    ).toBe(2);
    expect(
      (await db.show.findUniqueOrThrow({ where: { id: started } })).seatVersion,
    ).toBe(v0);
  });

  it('waits for a door batch holding the same tickets, then revokes after its scans', async () => {
    const order = await sell();
    const [high, last] = await db.ticket.findMany({
      where: { orderId: order.id },
      orderBy: { id: 'asc' },
    });
    // The row stored last gets the lowest id, so storage order and id order differ.
    const low = `00000000${last.id.slice(8)}`;
    await db.ticket.update({ where: { id: last.id }, data: { id: low } });
    const lock = (tx: Prisma.TransactionClient, id: string) =>
      tx.$queryRaw`SELECT "id" FROM "Ticket" WHERE "id" = ${id} FOR UPDATE`;
    let refunded!: Promise<request.Response>;
    await db.$transaction(
      async (tx) => {
        await lock(tx, low);
        refunded = refund(order.id).then((r) => r);
        for (let waiting = 0; !waiting;) {
          [{ waiting }] = await db.$queryRaw<{ waiting: number }[]>`
            SELECT count(*)::int AS waiting FROM pg_locks WHERE NOT granted`;
        }
        clock.advance(5000);
        await lock(tx, high.id);
      },
      { timeout: 15_000 },
    );
    expect((await refunded).status).toBe(200);
    const { tickets } = await reload(order.id);
    expect(tickets.map((t) => t.revokedAt)).toEqual([clock.now(), clock.now()]);
  });

  it('a crash between the provider and the commit is finished by the repair job', async () => {
    const order = await sell();
    const keys: string[] = [];
    const apiStub = app.get(StubProvider);
    const real = apiStub.refund.bind(apiStub);
    // The refund happens at the provider, then the answer is lost on the way back.
    jest
      .spyOn(apiStub, 'refund')
      .mockImplementationOnce(async (chargeId, key) => {
        keys.push(key);
        await real(chargeId, key);
        throw new Error('socket hang up');
      });
    const res = await refund(order.id).expect(202);
    expect(res.body.refundState).toBe('sending');
    expect((await reload(order.id)).refundState).toBe('sending');

    const workerStub = worker.get(StubProvider);
    const spy = jest.spyOn(workerStub, 'refund');
    const job = worker.get(RefundRepairJob);
    // A fresh claim may still be in flight on the API, so the job leaves it alone.
    await job.tick();
    expect(spy).not.toHaveBeenCalled();

    clock.advance(2 * 60_000 + 1);
    await job.tick();
    expect(spy).toHaveBeenCalledTimes(1);
    keys.push(spy.mock.calls[0][1]);
    expect(keys).toEqual([
      `refund:order:${order.id}`,
      `refund:order:${order.id}`,
    ]);

    const after = await reload(order.id);
    expect(after.refundState).toBe('done');
    expect(await ledgerTxns(after.refundId!)).toBe(1);
    expect(after.tickets.every((t) => t.revokedAt !== null)).toBe(true);
    expect(
      await db.auditLog.count({
        where: { action: 'refund', entityId: order.id },
      }),
    ).toBe(1);

    // A later tick finds nothing left to do.
    await job.tick();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await ledgerTxns(after.refundId!)).toBe(1);
  });
});
