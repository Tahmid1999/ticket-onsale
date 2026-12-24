import type { Show } from '@prisma/client';
import { PurgeJob } from '../src/purge/purge.job';
import { verifyTicket } from '../src/tickets/signing';
import { TicketsService } from '../src/tickets/tickets.service';
import { DoorWorld, sha } from './door-world';
import { bootWorker } from './helpers';

const MIN = 60_000;

type Flag = { id: string; kind: string; seat: string; door: number };
type Sample = { kind: string; seat: string; door: number; text: string };

describe('the door panel, sample tickets, the show list and the purge', () => {
  const w = new DoorWorld();
  const ago = (ms: number) => new Date(w.clock.now().getTime() - ms);

  const get = async (show: Show, path: string) => {
    const cookie = await w.cookie(show.workspaceId, 'manager');
    const res = await w
      .http()
      .get(`/org/shows/${show.id}/${path}`)
      .set('Cookie', cookie)
      .expect(200);
    return res.body as Record<string, unknown>;
  };

  beforeAll(() => w.start(), 30_000);

  afterAll(() => w.stop());

  it('counts who is in per door, with its phones and flags', async () => {
    const show = await w.show();
    const [a, b] = await w.sell(show.id, ['L-1-01', 'L-1-02']);
    const [gone] = await w.sell(show.id, ['L-1-03']);
    const [wrong] = await w.sell(show.id, ['C-1-01']);
    const one = await w.phone(show.id, 1, 'Gate A');
    const two = await w.phone(show.id, 1, 'Gate B');
    const dead = await w.phone(show.id, 2);
    await w.db.doorDevice.update({
      where: { id: dead.id },
      data: { revokedAt: w.clock.now() },
    });
    w.clock.advance(10 * MIN);
    await w.revoke(gone.id, ago(5 * MIN));
    await w
      .batch(one, [
        { seq: 1, ticketId: a.id, at: ago(4 * MIN) },
        { seq: 2, ticketId: b.id, at: ago(3 * MIN) },
        { seq: 3, ticketId: gone.id, at: ago(2 * MIN) },
      ])
      .expect(200);
    const second = [
      { seq: 1, ticketId: a.id, at: ago(MIN) },
      { seq: 2, ticketId: wrong.id, at: ago(0), override: true },
    ];
    await w.batch(two, second, 0, 12).expect(200);

    const { doors, flags } = await get(show, 'doors');
    const seen = w.clock.now().toISOString();
    expect(doors).toEqual([
      {
        door: 1,
        sold: 2,
        in: 4,
        devices: [
          { id: one.id, label: 'Gate A', lastSeenAt: seen, pending: 0 },
          { id: two.id, label: 'Gate B', lastSeenAt: seen, pending: 12 },
        ],
      },
      { door: 2, sold: 1, in: 0, devices: [] },
      { door: 3, sold: 0, in: 0, devices: [] },
    ]);
    expect(flags).toEqual([
      {
        id: expect.any(String) as string,
        kind: 'override',
        seat: 'C-1-01',
        door: 1,
        deviceLabel: 'Gate B',
        at: seen,
      },
      {
        id: expect.any(String) as string,
        kind: 'duplicate',
        seat: 'L-1-01',
        door: 1,
        deviceLabel: 'Gate B',
        at: ago(MIN).toISOString(),
        otherDoor: 1,
        otherDeviceLabel: 'Gate A',
        otherAt: ago(4 * MIN).toISOString(),
      },
      expect.objectContaining({ kind: 'revoked', seat: 'L-1-03' }),
    ]);
    const ids = (flags as Flag[]).map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('offers one sample of each kind, from simulated orders only', async () => {
    const show = await w.show();
    const real = await w.sell(show.id, ['L-1-01', 'C-1-01'], false);
    // A person can end up on the stub too; their ticket is still theirs.
    const [person] = await w.sell(show.id, ['L-1-02']);
    await w.db.fan.updateMany({
      where: { orders: { some: { id: person.orderId } } },
      data: { isBot: false },
    });
    await w.sell(show.id, ['L-1-03', 'L-1-04', 'C-1-02']);
    const [refunded] = await w.sell(show.id, ['R-1-01']);
    await w.revoke(refunded.id);

    const { door, tickets } = await get(show, 'sample-tickets');
    expect(door).toBe(1);
    const list = tickets as Sample[];
    expect(list.map((t) => [t.kind, t.seat, t.door])).toEqual([
      ['good', 'L-1-03', 1],
      ['other_door', 'C-1-02', 2],
      ['refunded', 'R-1-01', 3],
      ['forged', 'L-1-03', 1],
    ]);
    const pem = w.app.get(TicketsService).publicKeyPem();
    const read = list.map((t) => verifyTicket(t.text, pem));
    expect(read.map((p) => p?.seat)).toEqual([
      'L-1-03',
      'C-1-02',
      'R-1-01',
      undefined,
    ]);
    expect(list[3].text.split('.')[0]).toBe(list[0].text.split('.')[0]);
    for (const t of [...real, person]) {
      expect(JSON.stringify(tickets)).not.toContain(t.payload);
    }
  });

  it('does not offer a ticket that is already in as a good one', async () => {
    const show = await w.show();
    const [used] = await w.sell(show.id, ['L-1-01', 'L-1-02']);
    const phone = await w.phone(show.id, 1);
    await w
      .batch(phone, [{ seq: 1, ticketId: used.id, at: ago(0) }])
      .expect(200);
    const { tickets } = await get(show, 'sample-tickets');
    expect((tickets as Sample[])[0]).toMatchObject({
      kind: 'good',
      seat: 'L-1-02',
    });
  });

  it('has no samples when only real fans bought', async () => {
    const show = await w.show();
    await w.sell(show.id, ['L-1-01'], false);
    expect(await get(show, 'sample-tickets')).toEqual({ door: 1, tickets: [] });
  });

  it('every role lists the shows without money, and door still gets no statement', async () => {
    const show = await w.show();
    await w.show();
    const list = async (cookie: string) => {
      const res = await w.http().get('/org/shows').set('Cookie', cookie);
      return res.body as unknown;
    };
    for (const role of ['owner', 'manager', 'box_office', 'door'] as const) {
      const cookie = await w.cookie(show.workspaceId, role);
      expect(await list(cookie)).toEqual({
        shows: [
          {
            id: show.id,
            title: show.title,
            startsAt: show.startsAt.toISOString(),
            status: 'on_sale',
          },
        ],
      });
      await w
        .http()
        .get('/org/statement')
        .set('Cookie', cookie)
        .expect(role === 'door' ? 403 : 200);
    }
    await w.http().get('/org/shows').expect(401);
  });

  it('a show goes from upcoming to on sale, started and ended', async () => {
    const show = await w.show();
    const cookie = await w.cookie(show.workspaceId, 'door');
    const status = async (data: Partial<Show>) => {
      await w.db.show.update({ where: { id: show.id }, data });
      const res = await w.http().get('/org/shows').set('Cookie', cookie);
      return (res.body as { shows: { status: string }[] }).shows[0].status;
    };
    expect(await status({ onSaleAt: ago(-MIN) })).toBe('upcoming');
    expect(await status({ onSaleAt: ago(MIN) })).toBe('on_sale');
    expect(await status({ startsAt: ago(0) })).toBe('started');
    expect(await status({ endedAt: ago(0) })).toBe('ended');
  });

  it("the purge deletes the workspace's codes, phones and scans, and no other's", async () => {
    const [old, kept] = [await w.show(), await w.show()];
    for (const show of [old, kept]) {
      const [t] = await w.sell(show.id, ['L-1-01']);
      const phone = await w.phone(show.id, 1);
      await w
        .batch(phone, [{ seq: 1, ticketId: t.id, at: ago(0) }])
        .expect(200);
      await w.db.doorCode.create({
        data: {
          workspaceId: show.workspaceId,
          showId: show.id,
          codeHash: sha(show.id),
          createdBy: 'x',
          expiresAt: w.clock.now(),
        },
      });
    }
    await w.db.workspace.update({
      where: { id: old.workspaceId },
      data: { createdAt: ago(25 * 60 * MIN) },
    });
    const worker = await bootWorker(w.clock);
    try {
      await worker.get(PurgeJob).tick();
    } finally {
      await worker.close();
    }
    const left = async (workspaceId: string) => [
      await w.db.doorCode.count({ where: { workspaceId } }),
      await w.db.doorDevice.count({ where: { workspaceId } }),
      await w.db.doorScan.count({ where: { workspaceId } }),
      await w.db.ticket.count({ where: { order: { workspaceId } } }),
    ];
    expect(await left(old.workspaceId)).toEqual([0, 0, 0, 1]);
    expect(await left(kept.workspaceId)).toEqual([1, 1, 1, 1]);
  });
});
