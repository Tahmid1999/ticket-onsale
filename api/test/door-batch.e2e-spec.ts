/* eslint-disable @typescript-eslint/no-unsafe-member-access -- response bodies are read as loose JSON */
import type { Show } from '@prisma/client';
import Redis from 'ioredis';
import { redact } from '../src/hood/hood-stream';
import { HOOD_CHANNEL, type HoodEvent } from '../src/seats/hood-bus';
import { DoorWorld, type Scan } from './door-world';

const MIN = 60_000;

describe('merging what the phones saw', () => {
  const w = new DoorWorld();
  let show: Show;
  let seat = 1;

  const ticket = async () => {
    const label = `L-${Math.ceil(seat / 15)}-${String(((seat++ - 1) % 15) + 1).padStart(2, '0')}`;
    return (await w.sell(show.id, [label]))[0].id;
  };
  const ago = (ms: number) => new Date(w.clock.now().getTime() - ms);
  const scansOf = (ticketId: string) =>
    w.db.doorScan.findMany({
      where: { ticketId },
      orderBy: [{ correctedAt: 'asc' }, { id: 'asc' }],
    });
  const audits = (ticketId: string) =>
    w.db.auditLog.count({
      where: {
        action: 'door.override',
        after: { path: ['ticketId'], equals: ticketId },
      },
    });

  beforeAll(async () => {
    await w.start();
    show = await w.show();
  }, 30_000);

  afterAll(() => w.stop());

  // A scan cannot be older than its phone's join, so these phones joined yesterday.
  async function phone(door = 1) {
    const p = await w.phone(show.id, door);
    await w.db.doorDevice.update({
      where: { id: p.id },
      data: { createdAt: ago(24 * 60 * MIN) },
    });
    return p;
  }

  it('applies a replayed batch once, and does not flag it against itself', async () => {
    const p = await phone();
    const id = await ticket();
    const scans: Scan[] = [
      { seq: 1, ticketId: id, at: ago(MIN) },
      { seq: 2, at: ago(MIN), result: 'forged' },
    ];
    const first = await w.batch(p, scans).expect(200);
    expect(first.body).toMatchObject({ accepted: 2, lastSeq: 2 });
    const [before] = await scansOf(id);
    // The reply was lost; the phone sends the same scans again five seconds later.
    w.clock.advance(5000);
    const again = await w.batch(p, scans, 3 * MIN).expect(200);
    expect(again.body).toMatchObject({
      accepted: 0,
      lastSeq: 2,
      version: first.body.version as string,
    });
    const rows = await scansOf(id);
    expect(rows).toEqual([before]);
    expect(before).toMatchObject({ duplicateOf: null, revokedFlag: false });
    expect(await w.db.doorScan.count({ where: { deviceId: p.id } })).toBe(2);
  });

  it('keeps the first scan when the later phone has a clock 10 minutes slow', async () => {
    const right = await phone();
    const slow = await phone(2);
    const id = await ticket();
    // Real order: right at -2 min, slow at -1 min. By the phones' own clocks slow came first.
    await w
      .batch(slow, [{ seq: 1, ticketId: id, at: ago(MIN) }], -10 * MIN)
      .expect(200);
    await w
      .batch(right, [{ seq: 1, ticketId: id, at: ago(2 * MIN) }])
      .expect(200);
    const [first, second] = await scansOf(id);
    expect(first).toMatchObject({ deviceId: right.id, duplicateOf: null });
    expect(second).toMatchObject({ deviceId: slow.id, duplicateOf: first.id });
    expect(second.correctedAt).toEqual(ago(MIN));
    const device = await w.db.doorDevice.findUniqueOrThrow({
      where: { id: slow.id },
    });
    expect(device.clockOffsetMs).toBe(BigInt(10 * MIN));
  });

  it('gives the win to an earlier scan that arrives last, and repoints the rest', async () => {
    const [a, b, late] = [await phone(), await phone(), await phone()];
    const id = await ticket();
    await w.batch(a, [{ seq: 1, ticketId: id, at: ago(3 * MIN) }]).expect(200);
    await w.batch(b, [{ seq: 1, ticketId: id, at: ago(2 * MIN) }]).expect(200);
    await w
      .batch(late, [{ seq: 1, ticketId: id, at: ago(9 * MIN) }])
      .expect(200);
    const rows = await scansOf(id);
    expect(rows.map((r) => r.deviceId)).toEqual([late.id, a.id, b.id]);
    expect(rows.map((r) => r.duplicateOf)).toEqual([
      null,
      rows[0].id,
      rows[0].id,
    ]);
  });

  it('crowns one winner per ticket when two phones send the same tickets at once', async () => {
    const [a, b] = [await phone(), await phone()];
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) ids.push(await ticket());
    const from = (list: string[], ms: number) =>
      list.map((ticketId, i) => ({ seq: i + 1, ticketId, at: ago(ms) }));
    // Opposite orders are what would deadlock if locks were taken as the scans come.
    const replies = await Promise.all([
      w.batch(a, from(ids, MIN)),
      w.batch(b, from([...ids].reverse(), MIN)),
    ]);
    expect(replies.map((r) => r.status)).toEqual([200, 200]);
    for (const id of ids) {
      const rows = await scansOf(id);
      expect(rows).toHaveLength(2);
      expect(rows[0].duplicateOf).toBeNull();
      expect(rows[1].duplicateOf).toBe(rows[0].id);
    }
  });

  it('stores one copy when the same batch arrives twice at once', async () => {
    const p = await phone();
    const id = await ticket();
    const scans = [{ seq: 1, ticketId: id, at: ago(MIN), override: true }];
    const replies = await Promise.all([w.batch(p, scans), w.batch(p, scans)]);
    expect(replies.map((r) => r.status)).toEqual([200, 200]);
    expect(replies.map((r) => r.body.accepted as number).sort()).toEqual([
      0, 1,
    ]);
    expect(await scansOf(id)).toHaveLength(1);
    expect(await audits(id)).toBe(1);
  });

  it('flags a ticket let in after its refund, not one refunded after it was let in', async () => {
    const p = await phone();
    const [bad, fine] = [await ticket(), await ticket()];
    await w.revoke(bad, ago(5 * MIN));
    await w.revoke(fine, ago(MIN));
    await w
      .batch(p, [
        { seq: 1, ticketId: bad, at: ago(2 * MIN) },
        { seq: 2, ticketId: fine, at: ago(2 * MIN) },
      ])
      .expect(200);
    expect((await scansOf(bad))[0].revokedFlag).toBe(true);
    expect((await scansOf(fine))[0].revokedFlag).toBe(false);
  });

  it('writes one audit row per override, and none on a replay', async () => {
    const p = await phone(2);
    const id = await ticket();
    const scans = [{ seq: 1, ticketId: id, at: ago(MIN), override: true }];
    await w.batch(p, scans).expect(200);
    await w.batch(p, scans).expect(200);
    expect(await audits(id)).toBe(1);
    const row = await w.db.auditLog.findFirstOrThrow({
      where: { action: 'door.override', actor: p.id },
    });
    expect(row).toMatchObject({
      workspaceId: show.workspaceId,
      role: 'door',
      entity: 'door_scan',
    });
    // Not the phone's name: staff can type one, and this row outlives the daily purge.
    expect(row.after).toEqual({ ticketId: id, door: 2 });
  });

  it('stores refused scans without counting them as duplicates', async () => {
    const [a, b] = [await phone(), await phone()];
    const id = await ticket();
    await w
      .batch(a, [
        { seq: 1, ticketId: id, at: ago(3 * MIN), result: 'duplicate' },
      ])
      .expect(200);
    await w.batch(b, [{ seq: 1, ticketId: id, at: ago(MIN) }]).expect(200);
    const rows = await scansOf(id);
    expect(rows.map((r) => [r.result, r.duplicateOf])).toEqual([
      ['duplicate', null],
      ['admitted', null],
    ]);
  });

  it("keeps a scan of another show's or an unknown ticket, without the id", async () => {
    const p = await phone();
    const other = await w.show();
    const [foreign] = await w.sell(other.id, ['L-1-01']);
    await w
      .batch(p, [
        { seq: 1, ticketId: foreign.id, at: ago(MIN), result: 'other_show' },
        { seq: 2, ticketId: 'made up \u0000', at: ago(MIN), result: 'forged' },
      ])
      .expect(200);
    const rows = await w.db.doorScan.findMany({ where: { deviceId: p.id } });
    expect(rows.map((r) => r.ticketId)).toEqual([null, null]);
  });

  it('keeps a corrected time between the join and the moment it arrived', async () => {
    const p = await w.phone(show.id, 1);
    const joined = w.clock.now();
    w.clock.advance(MIN);
    const [early, ahead] = [await ticket(), await ticket()];
    await w
      .batch(p, [
        { seq: 1, ticketId: early, at: ago(60 * MIN) },
        { seq: 2, ticketId: ahead, at: ago(-60 * MIN) },
      ])
      .expect(200);
    expect((await scansOf(early))[0].correctedAt).toEqual(joined);
    expect((await scansOf(ahead))[0].correctedAt).toEqual(w.clock.now());
  });

  it('takes a phone whose clock fell back to 1970', async () => {
    const p = await phone();
    const id = await ticket();
    const skew = -w.clock.now().getTime() + 5 * MIN;
    await w
      .batch(p, [{ seq: 1, ticketId: id, at: ago(MIN) }], skew)
      .expect(200);
    expect((await scansOf(id))[0].correctedAt).toEqual(ago(MIN));
  });

  it('an empty batch is a heartbeat: it updates the phone and nothing else', async () => {
    const p = await phone();
    const res = await w.batch(p, [], 0, 7).expect(200);
    expect(res.body).toMatchObject({ accepted: 0, lastSeq: 0 });
    const row = await w.db.doorDevice.findUniqueOrThrow({
      where: { id: p.id },
    });
    expect(row).toMatchObject({ lastSeenAt: w.clock.now(), pending: 7 });
  });

  it.each([
    ['no sentAt', { sentAt: undefined }],
    ['a sentAt that is no date', { sentAt: '2026-02-31T25:00:00Z' }],
    ['a negative pending', { pending: -1 }],
    ['scans that are no list', { scans: 'none' }],
    ['a null scan', { scans: [null] }],
  ])('refuses a batch with %s', async (_name, patch) => {
    const p = await phone();
    const res = await w
      .http()
      .post('/door/batch')
      .set('Authorization', `Bearer ${p.token}`)
      .send({
        sentAt: w.clock.now().toISOString(),
        pending: 0,
        scans: [],
        ...patch,
      })
      .expect(400);
    expect(res.body.code).toBe('bad_batch');
  });

  it('refuses a malformed scan and more than 200, and takes 200', async () => {
    const p = await phone();
    const good = { seq: 1, at: ago(MIN) };
    const many = Array.from({ length: 201 }, (_, i) => ({
      ...good,
      seq: i + 1,
    }));
    await w.batch(p, many).expect(400);
    await w.batch(p, [{ ...good, seq: 1.5 }]).expect(400);
    await w
      .batch(p, [{ ...good, result: 'maybe' as Scan['result'] }])
      .expect(400);
    expect(await w.db.doorScan.count({ where: { deviceId: p.id } })).toBe(0);
    const res = await w.batch(p, many.slice(0, 200)).expect(200);
    expect(res.body).toMatchObject({ accepted: 200, lastSeq: 200 });
  });

  it('lets a phone send five batches a second, each phone on its own count', async () => {
    const p = await phone();
    const codes = await Promise.all(
      Array.from({ length: 12 }, async () => (await w.batch(p, [])).status),
    );
    expect(codes.filter((c) => c === 200).length).toBeGreaterThanOrEqual(5);
    expect(codes).toContain(429);
    await w.batch(await phone(), []).expect(200);
  });

  it('announces a batch once, without ticket ids or phone names', async () => {
    const sub = new Redis(process.env.REDIS_URL!);
    const raw: string[] = [];
    sub.on('message', (_channel, message) => raw.push(message));
    await sub.subscribe(HOOD_CHANNEL);
    try {
      const p = await phone();
      const scans: Scan[] = [
        { seq: 1, ticketId: await ticket(), at: ago(MIN) },
        { seq: 2, at: ago(MIN), result: 'forged' },
      ];
      await w.batch(p, scans).expect(200);
      await w.batch(p, scans).expect(200);
      await w.batch(p, []).expect(200);
      await new Promise((r) => setTimeout(r, 100));
      expect(raw).toHaveLength(1);
      const event = JSON.parse(raw[0]) as HoodEvent;
      expect(event).toMatchObject({ kind: 'door batch', show: show.id });
      expect(event.detail).toEqual({ door: 1, scans: 2, admitted: 1 });
      expect(redact(raw[0])).toEqual(event);
    } finally {
      await sub.quit();
    }
  });
});
