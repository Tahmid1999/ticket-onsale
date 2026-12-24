import { createHash, randomBytes } from 'node:crypto';
import type { Show } from '@prisma/client';
import { CaptureJob } from '../src/pay/capture.job';
import { FinishService } from '../src/pay/finish.service';
import { admittedKey, qhbKey, qKey } from '../src/queue/keys';
import { QueueService } from '../src/queue/queue.service';
import { AdmissionService } from '../src/queue/admission.service';
import { diffKey } from '../src/seats/seat-events';
import { PayWorld, type Fan } from './pay-world';

interface MyData {
  exportedAt: string;
  guest: Record<string, unknown>;
  holds: { id: string; seatIds: string[] }[];
  orders: {
    id: string;
    lines: { seat: string }[];
    tickets: {
      id: string;
      seat: string;
      payload: string;
      signature: string;
      revokedAt: string | null;
      scans: { at: string; door: number; result: string }[];
    }[];
  }[];
}

// Several tests buy, capture and scan first, which can pass 5 s on a busy machine.
jest.setTimeout(20_000);

const sha = (t: string) => createHash('sha256').update(t).digest('hex');

describe('a guest and their own data', () => {
  const w = new PayWorld();

  beforeAll(() => w.start(), 30_000);
  afterAll(() => w.stop());

  const erase = (f: Fan) => w.call('DELETE', '/fans/me', f);
  const exported = (f: Fan) => w.call('GET', '/fans/me/export', f);
  const fanRow = (f: Fan) =>
    w.db.fan.findUniqueOrThrow({ where: { id: f.id } });
  const holdRow = (id: string) =>
    w.db.hold.findUniqueOrThrow({ where: { id } });
  const ticketsOf = (f: Fan) =>
    w.db.ticket.findMany({
      where: { order: { fanId: f.id } },
      orderBy: { seat: { label: 'asc' } },
    });

  async function buy(f: Fan, showId: string, seatIds: string[]) {
    const holdId = await w.take(f, showId, seatIds);
    expect((await w.pay(f, holdId)).status).toBe(201);
    await w.authorize(holdId);
    await w.tick();
    expect(await w.get(FinishService).finish(holdId)).toBe('sold');
    const order = await w.db.order.findUniqueOrThrow({ where: { holdId } });
    expect(await w.get(CaptureJob).run(order.id)).toBe('captured');
    return order;
  }

  async function phone(show: Show, door: number) {
    const token = randomBytes(32).toString('base64url');
    await w.db.doorDevice.create({
      data: {
        workspaceId: show.workspaceId,
        showId: show.id,
        door,
        label: 'Phone',
        tokenHash: sha(token),
        createdAt: w.clock.now(),
      },
    });
    return { authorization: `Bearer ${token}` };
  }

  async function admit(auth: Record<string, string>, ticketId: string) {
    const at = w.clock.now().toISOString();
    const scans = [{ seq: 1, ticketId, scannedAt: at, result: 'admitted' }];
    const body = { sentAt: at, pending: 0, scans };
    const res = await w.call('POST', '/door/batch', undefined, auth, body);
    expect(res.status).toBe(200);
  }

  async function manager(workspaceId: string) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(w.clock.now().getTime() + 3_600_000);
    await w.db.invite.create({
      data: { workspaceId, role: 'manager', tokenHash: sha(token), expiresAt },
    });
    const res = await w.call('POST', '/org/join', undefined, {}, { token });
    expect(res.status).toBe(201);
    return { cookie: res.headers.getSetCookie()[0].split(';')[0] };
  }

  const accounts = () =>
    w.db.ledgerEntry.groupBy({
      by: ['account'],
      _sum: { amountCents: true },
      orderBy: { account: 'asc' },
    });

  it('exports what is stored about this guest and nothing of another', async () => {
    const { show, byLabel } = await w.show();
    const [me, other] = [await w.fan(), await w.fan()];
    const order = await buy(me, show.id, [byLabel('C-1-01').id]);
    const theirs = await buy(other, show.id, [byLabel('C-1-02').id]);
    const [ticket] = await ticketsOf(me);
    await admit(await phone(show, ticket.door), ticket.id);

    const res = await exported(me);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="my-data.json"',
    );
    expect(res.headers.get('cache-control')).toBe('no-store');
    const text = await res.text();
    const data = JSON.parse(text) as MyData;
    expect(data.exportedAt).toBe(w.clock.now().toISOString());
    expect(data.guest).toEqual({
      id: me.id,
      displayName: me.displayName,
      addressHash: 'x',
      createdAt: (await fanRow(me)).createdAt.toISOString(),
    });
    expect(data.holds.map((h) => h.id)).toEqual([order.holdId]);
    expect(data.orders.map((o) => o.id)).toEqual([order.id]);
    expect(data.orders[0].lines).toMatchObject([{ seat: 'C-1-01' }]);
    expect(data.orders[0].tickets).toEqual([
      {
        id: ticket.id,
        seat: 'C-1-01',
        door: ticket.door,
        payload: ticket.payload,
        signature: ticket.signature,
        createdAt: ticket.createdAt.toISOString(),
        revokedAt: null,
        scans: [
          {
            at: w.clock.now().toISOString(),
            door: ticket.door,
            result: 'admitted',
          },
        ],
      },
    ]);
    for (const secret of [other.id, theirs.id, theirs.holdId]) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toMatch(/platformFee|payout|transferId|deviceId/);
  });

  it('frees held seats, clears the cookie and forgets the guest', async () => {
    const { show, byLabel } = await w.show();
    const f = await w.fan();
    const ids = [byLabel('C-1-01').id, byLabel('C-1-02').id];
    const holdId = await w.take(f, show.id, ids);
    await w.redis.del(diffKey(show.id));

    const res = await erase(f);
    expect(res.status).toBe(204);
    const [cookie] = res.headers.getSetCookie();
    expect(cookie).toMatch(/^to_fan=;/);
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Expires=Thu, 01 Jan 1970');

    const row = await fanRow(f);
    expect(row.ipHash).toBe('purged');
    expect(row.displayName).toMatch(/^deleted-[0-9a-f]{8}$/);
    expect((await holdRow(holdId)).status).toBe('released');
    const seats = await w.db.seat.findMany({ where: { id: { in: ids } } });
    for (const s of seats) {
      expect(s).toMatchObject({ status: 'free', holdId: null });
    }
    const changed = await w.redis.lrange(diffKey(show.id), 0, -1);
    expect(changed.sort()).toEqual([...ids].sort());
    const after = await w.db.show.findUniqueOrThrow({ where: { id: show.id } });
    expect(after.seatVersion).toBe(2);
  });

  it('treats the old cookie of an erased guest as no cookie', async () => {
    const { show, byLabel } = await w.show();
    const f = await w.fan();
    expect((await erase(f)).status).toBe(204);
    expect((await exported(f)).status).toBe(401);
    expect((await erase(f)).status).toBe(401);
    expect((await w.call('DELETE', '/fans/me')).status).toBe(401);
    await expect(w.take(f, show.id, [byLabel('C-1-01').id])).rejects.toThrow(
      /take 40[14]/,
    );
    const res = await w.call('POST', '/fans/me', f);
    expect(res.status).toBe(201);
    const fresh = (await res.json()) as { id: string };
    expect(fresh.id).not.toBe(f.id);
    expect(res.headers.getSetCookie()[0]).toMatch(/^to_fan=s%3A/);
  });

  it('refuses a hold whose guest is erased while it is being taken', async () => {
    const { show, byLabel } = await w.show();
    const f = await w.fan();
    const pass = w.api.get(AdmissionService).sign(f.id, show.id);
    let taking!: Promise<Response>;
    await w.db.$transaction(async (tx) => {
      await tx.fan.update({ where: { id: f.id }, data: { ipHash: 'purged' } });
      const body = { seatIds: [byLabel('C-1-01').id] };
      const headers = { 'x-admission': pass };
      taking = w.call('POST', `/shows/${show.id}/holds`, f, headers, body);
      await new Promise((r) => setTimeout(r, 500));
    });
    expect((await taking).status).toBe(409);
    expect(await w.db.hold.count({ where: { fanId: f.id } })).toBe(0);
  });

  it('refuses while a payment is open and changes nothing', async () => {
    const { show, byLabel } = await w.show();
    const other = await w.show();
    const f = await w.fan();
    await buy(f, show.id, [byLabel('C-1-01').id]);
    const held = await w.take(f, other.show.id, [other.byLabel('C-1-01').id]);
    const paying = await w.take(f, show.id, [byLabel('C-1-02').id]);
    expect((await w.pay(f, paying)).status).toBe(201);
    const before = [await fanRow(f), await ticketsOf(f)];

    const res = await erase(f);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'paying' });
    expect(res.headers.getSetCookie()).toEqual([]);
    expect([await fanRow(f), await ticketsOf(f)]).toEqual(before);
    expect((await holdRow(held)).status).toBe('held');
    expect((await holdRow(paying)).status).toBe('paying');
  });

  it('revokes an unused ticket, keeps a used one and leaves the ledger alone', async () => {
    const { show, seats } = await w.show();
    const f = await w.fan();
    const pair = seats.filter((s) => s.door === seats[0].door).slice(0, 2);
    const order = await buy(
      f,
      show.id,
      pair.map((s) => s.id),
    );
    const [used, unused] = await ticketsOf(f);
    const auth = await phone(show, used.door);
    await admit(auth, used.id);
    const before = await accounts();
    expect(before.length).toBeGreaterThan(0);

    expect((await erase(f)).status).toBe(204);
    expect(await accounts()).toEqual(before);
    const [usedNow, unusedNow] = await ticketsOf(f);
    expect(usedNow).toEqual(used);
    expect(unusedNow).toEqual({ ...unused, revokedAt: w.clock.now() });
    expect(
      await w.db.order.findUniqueOrThrow({ where: { id: order.id } }),
    ).toMatchObject({ fanId: f.id, payment: 'captured' });

    const res = await w.call('GET', '/door/manifest', undefined, auth);
    const list = (await res.json()) as {
      tickets: { id: string }[];
      revoked: string[];
    };
    expect(list.revoked).toEqual([unused.id]);
    expect(list.tickets.map((t) => t.id)).toEqual([used.id]);
  });

  it('still lets the organizer refund an erased guest', async () => {
    const { show, byLabel } = await w.show();
    const f = await w.fan();
    const seat = byLabel('C-1-01').id;
    const order = await buy(f, show.id, [seat]);
    expect((await erase(f)).status).toBe(204);
    const auth = await manager(show.workspaceId);
    const path = `/org/orders/${order.id}/refund`;
    const res = await w.call('POST', path, undefined, auth);
    expect(res.status).toBeLessThan(300);
    expect(await res.json()).toMatchObject({ refundState: 'done' });
    expect(
      await w.db.seat.findUniqueOrThrow({ where: { id: seat } }),
    ).toMatchObject({ status: 'free' });
    await w.expectBalanced();
  });

  it('takes the guest out of every queue and drops their admissions', async () => {
    const [a, b] = [(await w.show()).show, (await w.show()).show];
    const [f, other] = [await w.fan(), await w.fan()];
    const queue = w.api.get(QueueService);
    await queue.join(a.id, f.id);
    await queue.join(a.id, other.id);
    await w.redis.zadd(admittedKey(b.id), w.clock.now().getTime(), f.id);

    expect((await erase(f)).status).toBe(204);
    for (const key of [qKey(a.id), qhbKey(a.id), admittedKey(b.id)]) {
      expect(await w.redis.zscore(key, f.id)).toBeNull();
    }
    expect(await queue.me(a.id, other.id)).toMatchObject({ position: 1 });
  });

  // Either the erase or the payment wins; the loser must leave nothing behind.
  async function expectSettled(f: Fan, erased: number) {
    expect([204, 409]).toContain(erased);
    const gone = (await fanRow(f)).ipHash === 'purged';
    expect(gone).toBe(erased === 204);
    if (!gone) return;
    const open = await w.db.hold.count({
      where: { fanId: f.id, status: { in: ['held', 'paying'] } },
    });
    expect(open).toBe(0);
    const live = (await ticketsOf(f)).filter((t) => !t.revokedAt);
    expect(live).toEqual([]);
  }

  // Started at the same instant the erase nearly always wins, so later rounds hold it back.
  async function eraseAfter(f: Fan, round: number) {
    await new Promise((r) => setTimeout(r, round * 4));
    return erase(f);
  }

  it('settles an erase and a payment started together, 20 times', async () => {
    const { show, seats } = await w.show();
    for (let i = 0; i < 20; i++) {
      const f = await w.fan();
      const holdId = await w.take(f, show.id, [seats[i].id]);
      const [gone, paid] = await Promise.all([
        eraseAfter(f, i),
        w.pay(f, holdId),
      ]);
      expect(paid.status).toBe(gone.status === 204 ? 409 : 201);
      await expectSettled(f, gone.status);
    }
  }, 60_000);

  it('settles an erase and a sale finishing together, 20 times', async () => {
    const { show, seats } = await w.show();
    for (let i = 0; i < 20; i++) {
      const f = await w.fan();
      const holdId = await w.take(f, show.id, [seats[i].id]);
      expect((await w.pay(f, holdId)).status).toBe(201);
      await w.authorize(holdId);
      await w.tick();
      const [gone, sold] = await Promise.all([
        eraseAfter(f, i),
        w.get(FinishService).finish(holdId),
      ]);
      expect(sold).toBe('sold');
      await expectSettled(f, gone.status);
    }
  }, 60_000);

  it('never leaves a hold with an erased guest who took it at that moment', async () => {
    const { show, seats } = await w.show();
    for (let i = 0; i < 20; i++) {
      const f = await w.fan();
      const [gone] = await Promise.all([
        erase(f),
        w.take(f, show.id, [seats[i].id]).catch(() => null),
      ]);
      expect(gone.status).toBe(204);
      await expectSettled(f, gone.status);
    }
  }, 60_000);
});
