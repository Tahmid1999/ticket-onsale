/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument -- response bodies are read as loose JSON */
import { createHash, randomBytes } from 'node:crypto';
import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import { PrismaClient, type Role } from '@prisma/client';
import request from 'supertest';
import { LedgerService } from '../src/ledger/ledger.service';
import { splitVat } from '../src/money/vat';
import { ShowsService } from '../src/shows/shows.service';
import { TicketsService } from '../src/tickets/tickets.service';
import { bootApi, flushRedis, resetDb } from './helpers';

const HOUR = 3_600_000;
const sha = (t: string) => createHash('sha256').update(t).digest('hex');

type Spec = {
  total: number;
  fee: number;
  stripeFee: number;
  sim?: boolean;
  refunded?: boolean;
  paidOut?: boolean;
  tag: string;
  at: Date;
};

describe('organizer dashboard', () => {
  let app: INestApplication;
  let db: PrismaClient;
  let wsId: string;
  let venueId: string;
  let showId: string;
  let totalSeats: number;
  let owner: string;
  let manager: string;
  let boxOffice: string;
  let door: string;
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer() as Server);
  const get = (path: string, cookie = owner) =>
    http().get(path).set('Cookie', cookie);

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

  async function newShow(ws: string, venue: string) {
    return (
      await app.get(ShowsService).createShow({
        workspaceId: ws,
        venueId: venue,
        title: 'Evening',
        startsAt: new Date(Date.now() + 5 * HOUR),
        onSaleAt: new Date('2026-11-01T10:00:00Z'),
        mode: 'real',
        kind: 'onsale',
        payoutAt: new Date(Date.now() + 8 * HOUR),
      })
    ).id;
  }

  // An order of two seats written straight to the database, with the postings its state implies.
  async function order(s: Spec, show = showId, ws = wsId) {
    const provider = s.sim ? 'stub' : 'stripe';
    const fan = await db.fan.create({
      data: { displayName: `Guest ${s.tag}`, ipHash: 'x', isBot: false },
    });
    const seats = await db.seat.findMany({
      where: { showId: show, status: 'free' },
      orderBy: { label: 'asc' },
      take: 2,
    });
    const hold = await db.hold.create({
      data: {
        showId: show,
        fanId: fan.id,
        seatIds: seats.map((x) => x.id),
        provider,
        status: 'sold',
      },
    });
    await db.seat.updateMany({
      where: { id: { in: seats.map((x) => x.id) } },
      data: { status: 'sold', holdId: hold.id },
    });
    const each = s.total / 2;
    const { vatCents, netCents } = splitVat(each, 700);
    const created = await db.order.create({
      data: {
        workspaceId: ws,
        showId: show,
        fanId: fan.id,
        holdId: hold.id,
        totalCents: s.total,
        platformFeeCents: s.fee,
        payment: 'captured',
        chargeId: `ch_${provider}_dash_${s.tag}`,
        isSimulated: !!s.sim,
        createdAt: s.at,
        refundState: s.refunded ? 'done' : 'none',
        refundId: s.refunded ? `re_dash_${s.tag}` : null,
        payoutState: s.paidOut ? 'done' : 'none',
        transferId: s.paidOut ? `tr_dash_${s.tag}` : null,
        lines: {
          create: seats.map((x) => ({
            seatId: x.id,
            grossCents: each,
            vatBps: 700,
            vatCents,
            netCents,
          })),
        },
      },
    });
    const ledger = app.get(LedgerService);
    const base = { workspaceId: ws, sim: !!s.sim };
    await db.$transaction(async (tx) => {
      await app.get(TicketsService).issue(tx, created.id, seats);
      await ledger.post(tx, {
        ref: created.chargeId!,
        isSimulated: created.isSimulated,
        lines: ledger.captureLines({
          grossCents: s.total,
          platformFeeCents: s.fee,
          stripeFeeCents: s.stripeFee,
          ...base,
        }),
      });
      if (s.refunded) {
        await ledger.post(tx, {
          ref: created.refundId!,
          isSimulated: created.isSimulated,
          lines: ledger.refundLines({
            grossCents: s.total,
            platformFeeCents: s.fee,
            ...base,
          }),
        });
        await tx.seat.updateMany({
          where: { id: { in: seats.map((x) => x.id) } },
          data: { status: 'free', holdId: null },
        });
      }
      if (s.paidOut) {
        await ledger.post(tx, {
          ref: created.transferId!,
          isSimulated: created.isSimulated,
          lines: ledger.payoutLines({
            amountCents: s.total - s.fee,
            ...base,
          }),
        });
      }
    });
    ids[s.tag] = created.id;
    return created;
  }

  beforeAll(async () => {
    await resetDb();
    await flushRedis();
    app = await bootApi();
    db = new PrismaClient();
    const ws = await db.workspace.create({
      data: { slug: 'dash-ws', name: 'Dash', isSeeded: false },
    });
    wsId = ws.id;
    venueId = (
      await db.venue.create({
        data: { workspaceId: wsId, template: 'theatre500', name: 'Hall' },
      })
    ).id;
    owner = await member('owner');
    manager = await member('manager');
    boxOffice = await member('box_office');
    door = await member('door');

    showId = await newShow(wsId, venueId);
    totalSeats = await db.seat.count({ where: { showId } });
    const t0 = Date.UTC(2026, 10, 20, 12);
    const at = (m: number) => new Date(t0 + m * 60_000);
    // Real: A paid out, B refunded, C still pending. Sim: S1, S2.
    await order({
      tag: 'A',
      total: 10000,
      fee: 400,
      stripeFee: 320,
      paidOut: true,
      at: at(1),
    });
    await order({ tag: 'C', total: 3000, fee: 120, stripeFee: 100, at: at(3) });
    await order({
      tag: 'S1',
      total: 4000,
      fee: 160,
      stripeFee: 30,
      sim: true,
      at: at(4),
    });
    await order({
      tag: 'S2',
      total: 2000,
      fee: 80,
      stripeFee: 0,
      sim: true,
      at: at(5),
    });
    // Last: a refunded order's seats go back on sale and the next order would take them.
    await order({
      tag: 'B',
      total: 5000,
      fee: 200,
      stripeFee: 170,
      refunded: true,
      at: at(2),
    });
  });

  afterAll(async () => {
    await db.$disconnect();
    await app.close();
  });

  it('the summary returns exact cents for every field, sim kept apart', async () => {
    const res = await get(`/org/shows/${showId}/summary`).expect(200);
    expect(res.body).toEqual({
      seatsLeft: totalSeats - 8,
      sold: 4,
      grossCents: 13000,
      vatCents: 850,
      platformFeeCents: 520,
      stripeFeeCents: 590,
      refundedCents: 5000,
      netToOrganizerCents: 12480,
      // The payout panel counts every captured order, sim ones included (pending = C, S1, S2).
      payout: {
        payoutAt: expect.any(String),
        accountStatus: 'none',
        orders: { pending: 3, sent: 1, refunded: 1 },
        sentCents: 9600,
      },
      sim: {
        orders: 2,
        sold: 4,
        grossCents: 6000,
        platformFeeCents: 240,
        stripeFeeCents: 30,
        refundedCents: 0,
      },
    });
  });

  it('netToOrganizerCents is the organizer_payable balance (sign flipped) plus paid out', async () => {
    const refs = (
      await db.order.findMany({
        where: { showId, isSimulated: false },
        select: { chargeId: true, refundId: true, transferId: true },
      })
    ).flatMap((o) => [o.chargeId, o.refundId, o.transferId]);
    const payable = await db.ledgerEntry.aggregate({
      where: {
        account: 'organizer_payable',
        workspaceId: wsId,
        ref: { in: refs.filter((r): r is string => !!r) },
      },
      _sum: { amountCents: true },
    });
    const balance = payable._sum.amountCents ?? 0;
    expect(balance).toBe(-2880);
    const res = await get(`/org/shows/${showId}/summary`).expect(200);
    expect(res.body.netToOrganizerCents).toBe(
      -balance + res.body.payout.sentCents,
    );
  });

  it('owner, manager and box office read the summary and statement; door is refused', async () => {
    for (const c of [owner, manager, boxOffice]) {
      await get(`/org/shows/${showId}/summary`, c).expect(200);
      await get('/org/statement', c).expect(200);
    }
    await get(`/org/shows/${showId}/summary`, door).expect(403);
    await get('/org/statement', door).expect(403);
  });

  it('an unknown show is 404', async () => {
    await get('/org/shows/nope/summary').expect(404);
    await get('/org/shows/nope/orders').expect(404);
  });

  it('the orders list shows seats and badges, newest first; door is refused', async () => {
    const res = await get(`/org/shows/${showId}/orders`, boxOffice).expect(200);
    expect(res.body.nextCursor).toBeNull();
    const rows = res.body.orders;
    expect(rows.map((o: { id: string }) => o.id)).toEqual(
      ['S2', 'S1', 'C', 'B', 'A'].map((t) => ids[t]),
    );
    const by = (t: string) => rows.find((o: { id: string }) => o.id === ids[t]);
    expect(by('A').badges).toEqual(['paid out']);
    expect(by('B').badges).toEqual(['refunded']);
    expect(by('C').badges).toEqual(['sold']);
    expect(by('S1').badges).toEqual(['sold', 'sim']);
    expect(by('A')).toMatchObject({ totalCents: 10000, platformFeeCents: 400 });
    expect(by('A').seats).toHaveLength(2);
    expect(typeof by('A').seats[0]).toBe('string');
    const res403 = await get(`/org/shows/${showId}/orders`, door).expect(403);
    expect(res403.body.code).toBe('role_forbidden');
  });

  it('the orders list pages by 50 with a keyset cursor', async () => {
    const big = await newShow(wsId, venueId);
    const fan = await db.fan.create({
      data: { displayName: 'Bulk', ipHash: 'x', isBot: false },
    });
    const when = new Date(Date.UTC(2026, 10, 21));
    for (let i = 0; i < 52; i++) {
      const hold = await db.hold.create({
        data: {
          showId: big,
          fanId: fan.id,
          seatIds: [],
          provider: 'stub',
          status: 'sold',
        },
      });
      await db.order.create({
        data: {
          workspaceId: wsId,
          showId: big,
          fanId: fan.id,
          holdId: hold.id,
          totalCents: 1000,
          platformFeeCents: 40,
          payment: 'captured',
          chargeId: `ch_stub_bulk_${i}`,
          isSimulated: true,
          createdAt: when,
        },
      });
    }
    const p1 = await get(`/org/shows/${big}/orders`).expect(200);
    expect(p1.body.orders).toHaveLength(50);
    expect(p1.body.nextCursor).toEqual(expect.any(String));
    const p2 = await get(
      `/org/shows/${big}/orders?cursor=${p1.body.nextCursor}`,
    ).expect(200);
    expect(p2.body.orders).toHaveLength(2);
    expect(p2.body.nextCursor).toBeNull();
    const all = [...p1.body.orders, ...p2.body.orders].map(
      (o: { id: string }) => o.id,
    );
    expect(new Set(all).size).toBe(52);
    await get(`/org/shows/${big}/orders?cursor=garbage`).expect(400);
  });

  it('the statement lists each show with gross, VAT, fee, net and paid out', async () => {
    const res = await get('/org/statement').expect(200);
    const row = res.body.shows.find(
      (s: { showId: string }) => s.showId === showId,
    );
    expect(row).toEqual({
      showId,
      title: 'Evening',
      grossCents: 13000,
      vatCents: 850,
      platformFeeCents: 520,
      netCents: 12480,
      paidOutCents: 9600,
    });
  });

  it('the audit log is owner and manager only, newest first, 50 per page', async () => {
    await get('/org/audit', boxOffice).expect(403);
    await get('/org/audit', door).expect(403);
    await db.auditLog.createMany({
      data: Array.from({ length: 120 }, (_, i) => ({
        workspaceId: wsId,
        actor: 'system',
        role: 'system',
        action: 'payout',
        entity: 'order',
        entityId: `e${i}`,
        at: new Date(Date.UTC(2030, 0, 1, 0, 0, Math.floor(i / 3))),
      })),
    });
    const seen: { id: string; at: string }[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const path: string = cursor
        ? `/org/audit?cursor=${cursor}`
        : '/org/audit';
      const res = await get(path, manager).expect(200);
      expect(res.body.entries.length).toBeLessThanOrEqual(50);
      seen.push(...res.body.entries);
      cursor = res.body.nextCursor;
      pages++;
    } while (cursor);
    expect(pages).toBe(Math.ceil(seen.length / 50));
    expect(seen.length).toBeGreaterThanOrEqual(120);
    expect(new Set(seen.map((e) => e.id)).size).toBe(seen.length);
    const times = seen.map((e) => Date.parse(e.at));
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("another workspace's audit rows never appear", async () => {
    const other = await db.workspace.create({
      data: { slug: 'dash-other', name: 'Other', isSeeded: false },
    });
    await db.auditLog.create({
      data: {
        workspaceId: other.id,
        actor: 'system',
        role: 'system',
        action: 'payout',
        entity: 'order',
        entityId: 'foreign-entity',
        at: new Date(Date.UTC(2031, 0, 1)),
      },
    });
    const res = await get('/org/audit').expect(200);
    expect(
      res.body.entries.some(
        (e: { entityId: string }) => e.entityId === 'foreign-entity',
      ),
    ).toBe(false);
  });
});
