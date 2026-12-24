import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { FixedClock } from '../src/clock';
import { ConnectService } from '../src/connect/connect.service';
import { LedgerService } from '../src/ledger/ledger.service';
import { PurgeJob, PurgeSchedule } from '../src/purge/purge.job';
import { makeQueue, QUEUES } from '../src/queues';
import { RACE_SLUG } from '../src/race/race.service';
import { ShowsService } from '../src/shows/shows.service';
import { TicketsService } from '../src/tickets/tickets.service';
import { bootWorker, flushRedis, resetDb } from './helpers';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('hourly purge of visitor workspaces', () => {
  const clock = new FixedClock();
  let worker: INestApplication;
  let db: PrismaClient;
  let n = 0;
  const savedKey = process.env.STRIPE_SECRET_KEY;
  const closeAccount = jest.fn((id: string, body: unknown) =>
    Promise.resolve({ id, body }),
  );

  const tick = () => worker.get(PurgeJob).tick();
  const ago = (ms: number) => new Date(clock.now().getTime() - ms);
  const reload = (id: string) =>
    db.workspace.findUniqueOrThrow({ where: { id } });

  async function workspace(
    slug: string,
    age: number,
    opts: { seeded?: boolean; account?: boolean } = {},
  ) {
    const ws = await db.workspace.create({
      data: {
        slug,
        name: `Name ${slug}`,
        isSeeded: opts.seeded ?? false,
        createdAt: ago(age),
        ...(opts.account && {
          stripeAccountId: `acct_test_${slug}`,
          accountStatus: 'active',
        }),
      },
    });
    const venue = await db.venue.create({
      data: { workspaceId: ws.id, template: 'theatre500', name: 'Hall' },
    });
    await db.member.createMany({
      data: [
        { workspaceId: ws.id, role: 'owner', label: 'Owner' },
        { workspaceId: ws.id, role: 'manager', label: 'Manager' },
      ],
    });
    await db.invite.create({
      data: {
        workspaceId: ws.id,
        role: 'box_office',
        tokenHash: `hash-${slug}`,
        expiresAt: new Date(clock.now().getTime() + DAY),
      },
    });
    const show = await worker.get(ShowsService).createShow({
      workspaceId: ws.id,
      venueId: venue.id,
      title: `Show of ${slug}`,
      startsAt: ago(age - HOUR),
      onSaleAt: ago(age),
      mode: 'real',
      kind: 'onsale',
    });
    return { id: ws.id, showId: show.id };
  }

  // A captured sim sale with its capture posted, so the organizer is owed its share.
  async function sell(showId: string) {
    const show = await db.show.findUniqueOrThrow({ where: { id: showId } });
    const fan = await db.fan.create({
      data: { displayName: `Guest ${5000 + n}`, ipHash: 'x', isBot: false },
    });
    const seats = await db.seat.findMany({
      where: { showId, status: 'free' },
      orderBy: { label: 'asc' },
      take: 2,
    });
    const seatIds = seats.map((s) => s.id);
    const hold = await db.hold.create({
      data: {
        showId,
        fanId: fan.id,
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
        workspaceId: show.workspaceId,
        showId,
        fanId: fan.id,
        holdId: hold.id,
        totalCents,
        platformFeeCents: Math.round(totalCents * 0.04),
        payment: 'captured',
        chargeId: `ch_stub_purge_${n++}`,
        isSimulated: true,
      },
    });
    const ledger = worker.get(LedgerService);
    await db.$transaction(async (tx) => {
      await worker.get(TicketsService).issue(tx, order.id, seats);
      await ledger.post(tx, {
        ref: order.chargeId!,
        isSimulated: true,
        lines: ledger.captureLines({
          grossCents: order.totalCents,
          platformFeeCents: order.platformFeeCents,
          stripeFeeCents: 0,
          workspaceId: order.workspaceId,
          sim: true,
        }),
      });
    });
    return order;
  }

  async function payOut(orderId: string) {
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    const ledger = worker.get(LedgerService);
    await db.$transaction((tx) =>
      ledger.post(tx, {
        ref: `sim_tr_purge_${orderId}`,
        isSimulated: true,
        lines: ledger.payoutLines({
          amountCents: order.totalCents - order.platformFeeCents,
          workspaceId: order.workspaceId,
          sim: true,
        }),
      }),
    );
  }

  const ledgerSums = async () =>
    (
      await db.ledgerEntry.groupBy({
        by: ['account', 'workspaceId'],
        _sum: { amountCents: true },
        _count: true,
        orderBy: [{ account: 'asc' }, { workspaceId: 'asc' }],
      })
    ).map((r) => [r.account, r.workspaceId, r._sum.amountCents, r._count]);

  beforeAll(async () => {
    // Blank, not deleted: each new PrismaClient loads .env again and would put it back.
    process.env.STRIPE_SECRET_KEY = '';
    await resetDb();
    await flushRedis();
    worker = await bootWorker(clock);
    db = new PrismaClient();
    // Tests never reach Stripe: the account close goes to this fake client.
    Object.assign(worker.get(ConnectService), {
      stripe: { v2: { core: { accounts: { close: closeAccount } } } },
    });
  });

  beforeEach(() => closeAccount.mockClear());

  afterAll(async () => {
    await db.$disconnect();
    await worker.close();
    if (savedKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = savedKey;
  });

  it('leaves a workspace younger than 24 h alone', async () => {
    const ws = await workspace('young', 23 * HOUR, { account: true });
    await tick();
    const row = await reload(ws.id);
    expect(row.name).toBe('Name young');
    expect(row.purgedAt).toBeNull();
    expect(await db.member.count({ where: { workspaceId: ws.id } })).toBe(2);
    expect(closeAccount).not.toHaveBeenCalled();
  });

  it('never purges the seeded workspace, however old', async () => {
    const ws = await workspace('seeded', 90 * DAY, {
      seeded: true,
      account: true,
    });
    await tick();
    const row = await reload(ws.id);
    expect(row.name).toBe('Name seeded');
    expect(row.purgedAt).toBeNull();
    expect(row.accountStatus).toBe('active');
    expect(await db.member.count({ where: { workspaceId: ws.id } })).toBe(2);
    expect(await db.invite.count({ where: { workspaceId: ws.id } })).toBe(1);
    expect(
      (await db.show.findUniqueOrThrow({ where: { id: ws.showId } })).title,
    ).toBe('Show of seeded');
    expect(await db.auditLog.count({ where: { workspaceId: ws.id } })).toBe(0);
    expect(closeAccount).not.toHaveBeenCalled();
  });

  it('never purges the workspace the seat races run in', async () => {
    const ws = await workspace(RACE_SLUG, 90 * DAY);
    await tick();
    const row = await reload(ws.id);
    expect(row.name).toBe(`Name ${RACE_SLUG}`);
    expect(row.purgedAt).toBeNull();
    expect(
      (await db.show.findUniqueOrThrow({ where: { id: ws.showId } })).title,
    ).toBe(`Show of ${RACE_SLUG}`);
  });

  it('turns a 25 h old workspace into a tombstone with one audit row', async () => {
    const ws = await workspace('old', 25 * HOUR);
    await tick();
    const row = await reload(ws.id);
    expect(row.name).toBe(`purged-ws-${ws.id.slice(-4)}`);
    expect(row.purgedAt).toEqual(clock.now());
    expect(await db.member.count({ where: { workspaceId: ws.id } })).toBe(0);
    expect(await db.invite.count({ where: { workspaceId: ws.id } })).toBe(0);
    const show = await db.show.findUniqueOrThrow({ where: { id: ws.showId } });
    expect(show.title).toBe('purged show');
    const audit = await db.auditLog.findMany({
      where: { workspaceId: ws.id, action: 'workspace.purge' },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actor: 'system',
      role: 'system',
      entity: 'workspace',
      entityId: ws.id,
    });

    // A tombstone is not purged again.
    clock.advance(HOUR);
    await tick();
    expect(
      await db.auditLog.count({
        where: { workspaceId: ws.id, action: 'workspace.purge' },
      }),
    ).toBe(1);
    expect((await reload(ws.id)).purgedAt).toEqual(row.purgedAt);
  });

  it('closes the account of a tombstone that is owed nothing, once', async () => {
    const ws = await workspace('owed-nothing', 25 * HOUR, { account: true });
    await tick();
    expect(closeAccount).toHaveBeenCalledTimes(1);
    expect(closeAccount).toHaveBeenCalledWith('acct_test_owed-nothing', {
      applied_configurations: ['recipient'],
    });
    expect((await reload(ws.id)).accountStatus).toBe('closed');

    clock.advance(HOUR);
    await tick();
    expect(closeAccount).toHaveBeenCalledTimes(1);
  });

  it('anonymises guest fans older than 24 h and keeps their ids', async () => {
    const old = await db.fan.create({
      data: {
        displayName: 'Guest 1234',
        ipHash: 'abc',
        isBot: false,
        createdAt: ago(25 * HOUR),
      },
    });
    const fresh = await db.fan.create({
      data: {
        displayName: 'Guest 2345',
        ipHash: 'def',
        isBot: false,
        createdAt: ago(23 * HOUR),
      },
    });
    const bot = await db.fan.create({
      data: {
        displayName: 'Bot 7',
        ipHash: 'ghi',
        isBot: true,
        createdAt: ago(25 * HOUR),
      },
    });
    await tick();
    expect(await db.fan.findUniqueOrThrow({ where: { id: old.id } })).toEqual({
      ...old,
      displayName: 'Guest ----',
      ipHash: 'purged',
    });
    expect(await db.fan.findUniqueOrThrow({ where: { id: fresh.id } })).toEqual(
      fresh,
    );
    expect(await db.fan.findUniqueOrThrow({ where: { id: bot.id } })).toEqual(
      bot,
    );
  });

  it('registers the hourly job', async () => {
    await worker.get(PurgeSchedule).start();
    const queue = makeQueue(QUEUES.purge);
    try {
      const schedulers = await queue.getJobSchedulers();
      expect(schedulers).toHaveLength(1);
      expect(schedulers[0]).toMatchObject({ pattern: '0 * * * *', tz: 'UTC' });
    } finally {
      await queue.close();
    }
  });

  // Every test from here on posts ledger rows.

  it('keeps orders, tickets and ledger rows of a purged workspace; ledger sums do not move', async () => {
    const ws = await workspace('with-sales', 25 * HOUR);
    const a = await sell(ws.showId);
    const b = await sell(ws.showId);
    await payOut(a.id);
    const orders = await db.order.findMany({
      where: { workspaceId: ws.id },
      orderBy: { id: 'asc' },
    });
    const tickets = await db.ticket.findMany({
      where: { orderId: { in: [a.id, b.id] } },
      orderBy: { id: 'asc' },
    });
    const sums = await ledgerSums();
    const rows = await db.ledgerEntry.count();

    await tick();

    expect((await reload(ws.id)).purgedAt).not.toBeNull();
    expect(
      await db.order.findMany({
        where: { workspaceId: ws.id },
        orderBy: { id: 'asc' },
      }),
    ).toEqual(orders);
    expect(
      await db.ticket.findMany({
        where: { orderId: { in: [a.id, b.id] } },
        orderBy: { id: 'asc' },
      }),
    ).toEqual(tickets);
    expect(await ledgerSums()).toEqual(sums);
    expect(await db.ledgerEntry.count()).toBe(rows);
  });

  it('keeps the account open while organizer_payable is not 0, and closes it once it is', async () => {
    const ws = await workspace('still-owed', 25 * HOUR, { account: true });
    const order = await sell(ws.showId);
    await tick();
    const row = await reload(ws.id);
    expect(row.purgedAt).not.toBeNull();
    expect(row.accountStatus).toBe('active');
    expect(closeAccount).not.toHaveBeenCalled();

    // Retried every run until the payout lands.
    clock.advance(HOUR);
    await tick();
    expect(closeAccount).not.toHaveBeenCalled();

    await payOut(order.id);
    clock.advance(HOUR);
    await tick();
    expect(closeAccount).toHaveBeenCalledWith('acct_test_still-owed', {
      applied_configurations: ['recipient'],
    });
    expect((await reload(ws.id)).accountStatus).toBe('closed');
  });
});
