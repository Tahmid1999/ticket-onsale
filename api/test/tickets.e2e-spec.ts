import { createHmac } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { FixedClock } from '../src/clock';
import { ShowsService } from '../src/shows/shows.service';
import { verifyTicket } from '../src/tickets/signing';
import { TicketsService } from '../src/tickets/tickets.service';
import { bootApi, resetDb } from './helpers';

describe('tickets', () => {
  let app: INestApplication;
  let db: PrismaClient;
  let showId: string;
  let workspaceId: string;
  let n = 0;

  beforeAll(async () => {
    await resetDb();
    db = new PrismaClient();
    app = await bootApi({ clock: new FixedClock(), port: 4130 });
    workspaceId = (
      await db.workspace.create({
        data: { slug: 'w', name: 'W', isSeeded: true },
      })
    ).id;
    const venueId = (
      await db.venue.create({
        data: { workspaceId, template: 'theatre500', name: 'Hall' },
      })
    ).id;
    showId = (
      await app.get(ShowsService).createShow({
        workspaceId,
        venueId,
        title: 'Evening',
        startsAt: new Date('2026-12-20T19:00:00Z'),
        onSaleAt: new Date('2026-12-01T10:00:00Z'),
        mode: 'real',
        kind: 'onsale',
      })
    ).id;
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  async function fan() {
    const f = await db.fan.create({
      data: { displayName: `Guest ${2000 + n++}`, ipHash: 'x', isBot: false },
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

  // Task 7 builds orders for real; here the rows are written directly.
  async function sell(fanId: string, labels: string[]) {
    const seats = await db.seat.findMany({
      where: { showId, label: { in: labels } },
    });
    const hold = await db.hold.create({
      data: {
        showId,
        fanId,
        seatIds: seats.map((x) => x.id),
        provider: 'stub',
        status: 'sold',
      },
    });
    const order = await db.order.create({
      data: {
        workspaceId,
        showId,
        fanId,
        holdId: hold.id,
        totalCents: 0,
        platformFeeCents: 0,
        payment: 'captured',
        isSimulated: true,
      },
    });
    const tickets = await db.$transaction((tx) =>
      app.get(TicketsService).issue(tx, order.id, seats),
    );
    return { order, tickets };
  }

  const get = (path: string, cookie?: string) =>
    fetch(`http://127.0.0.1:4130${path}`, {
      headers: cookie ? { cookie } : {},
    });

  it('serves a public key that verifies the qr of the fan own tickets', async () => {
    const f = await fan();
    await sell(f.id, ['C-4-07', 'C-4-06']);
    const keyRes = await get('/tickets/public-key');
    const { publicKeyPem } = (await keyRes.json()) as { publicKeyPem: string };
    const res = await get(`/tickets/mine?show=${showId}`, f.cookie);
    expect(res.status).toBe(200);
    const mine = (await res.json()) as {
      id: string;
      label: string;
      door: number;
      qr: string;
    }[];
    expect(mine.map((t) => t.label)).toEqual(['C-4-06', 'C-4-07']);
    for (const t of mine) {
      expect(t.door).toBe(2);
      expect(verifyTicket(t.qr, publicKeyPem)).toEqual({
        t: t.id,
        s: showId,
        d: 2,
        seat: t.label,
        v: 1,
      });
    }
  });

  it('does not return another fan tickets', async () => {
    const a = await fan();
    const b = await fan();
    await sell(a.id, ['L-1-01']);
    const { tickets } = await sell(b.id, ['R-1-01']);
    const res = await get(`/tickets/mine?show=${showId}`, a.cookie);
    const ids = ((await res.json()) as { id: string }[]).map((t) => t.id);
    expect(ids).not.toContain(tickets[0].id);
    expect(ids).toHaveLength(1);
  });

  it('rejects a missing show and a missing cookie', async () => {
    const f = await fan();
    expect((await get('/tickets/mine', f.cookie)).status).toBe(400);
    expect((await get(`/tickets/mine?show=${showId}`)).status).toBe(401);
  });
});
