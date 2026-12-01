import { Logger } from '@nestjs/common';
import { makeQueue, QUEUES } from '../src/queues';
import { CaptureJob } from '../src/pay/capture.job';
import { FinishService } from '../src/pay/finish.service';
import { StubProvider } from '../src/pay/stub.provider';
import { SweepJob } from '../src/holds/sweep.job';
import { PayWorld } from './pay-world';

describe('sweeper', () => {
  const w = new PayWorld();
  const cancelQueue = makeQueue(QUEUES.cancel);
  const sweep = () => w.get(SweepJob).tick();

  beforeAll(() => w.start());
  afterAll(async () => {
    await cancelQueue.close();
    await w.stop();
  });

  async function heldHold(labels = ['C-1-01', 'C-1-02']) {
    const { show, byLabel } = await w.show();
    const f = await w.fan();
    const seats = labels.map(byLabel);
    const holdId = await w.take(
      f,
      show.id,
      seats.map((s) => s.id),
    );
    return { show, f, seats, holdId };
  }

  async function payingHold(labels?: string[]) {
    const h = await heldHold(labels);
    expect((await w.pay(h.f, h.holdId)).status).toBe(201);
    return h;
  }

  const seatRows = (ids: string[]) =>
    w.db.seat.findMany({
      where: { id: { in: ids } },
      orderBy: { label: 'asc' },
    });
  const holdOf = (id: string) => w.db.hold.findUniqueOrThrow({ where: { id } });
  const payingUntil = async (holdId: string) =>
    (await w.db.seat.findFirstOrThrow({ where: { holdId } })).payingUntil!;
  const expire = async (holdId: string) =>
    w.clock.set(await payingUntil(holdId));
  const kinds = async () => (await w.settleHood()).map((e) => e.kind);
  const intentStatus = async (pi: string) =>
    (await w.db.stubIntent.findUniqueOrThrow({ where: { id: pi } })).status;

  it('frees an expired held hold and releases it', async () => {
    const { seats, holdId, show } = await heldHold();
    const ids = seats.map((s) => s.id);
    const until = (await seatRows(ids))[0].heldUntil!;
    const before = (
      await w.db.show.findUniqueOrThrow({ where: { id: show.id } })
    ).seatVersion;
    w.hood.length = 0;
    await sweep();
    expect((await holdOf(holdId)).status).toBe('held');

    w.clock.set(until);
    await sweep();
    expect((await holdOf(holdId)).status).toBe('released');
    for (const s of await seatRows(ids)) {
      expect(s).toMatchObject({
        status: 'free',
        holdId: null,
        heldUntil: null,
      });
    }
    const after = await w.db.show.findUniqueOrThrow({ where: { id: show.id } });
    expect(after.seatVersion).toBe(before + 1);
    const ev = (await w.settleHood()).find((e) => e.kind === 'sweep.freed')!;
    expect(ev.detail).toMatchObject({ seats: 2 });
    expect(JSON.stringify(ev)).not.toContain('ipHash');
  });

  it('sells an expired paying hold whose intent is authorized instead of freeing it', async () => {
    const { seats, holdId, f } = await payingHold();
    await w.authorize(holdId);
    await w.tick();
    await expire(holdId);
    w.hood.length = 0;
    await sweep();
    expect((await holdOf(holdId)).status).toBe('sold');
    for (const s of await seatRows(seats.map((x) => x.id))) {
      expect(s.status).toBe('sold');
    }
    const orders = await w.db.order.findMany({ where: { holdId } });
    expect(orders).toHaveLength(1);
    expect(orders[0].fanId).toBe(f.id);
    expect(await kinds()).toContain('sweep.finished');
  });

  it('extends a processing hold once, then cancels it at the next expiry', async () => {
    const { seats, holdId, show } = await payingHold();
    const ids = seats.map((s) => s.id);
    // The bank screen is still open: authorization lands long after the first expiry.
    await w.get(StubProvider).stubAuthorize(await w.intentOf(holdId), {
      delayMs: 3_600_000,
      outcome: 'authorize',
    });
    const first = await payingUntil(holdId);
    w.clock.set(first);
    w.hood.length = 0;
    await sweep();
    expect(await holdOf(holdId)).toMatchObject({
      status: 'paying',
      extended: true,
    });
    const until = await payingUntil(holdId);
    expect(until.getTime()).toBe(first.getTime() + show.extendMs);
    for (const s of await seatRows(ids)) expect(s.status).toBe('paying');
    expect(await cancelQueue.getJob(`cancel-${holdId}`)).toBeFalsy();
    expect(await kinds()).toContain('sweep.extended');

    w.clock.set(until);
    w.hood.length = 0;
    await sweep();
    expect((await holdOf(holdId)).status).toBe('cancelled');
    for (const s of await seatRows(ids)) {
      expect(s).toMatchObject({
        status: 'free',
        holdId: null,
        payingUntil: null,
      });
    }
    expect(await cancelQueue.getJob(`cancel-${holdId}`)).toBeTruthy();
    expect(await kinds()).toContain('sweep.cancelled');
  });

  it('extends from now, not from a window long past, when the sweep runs late', async () => {
    const { holdId, show } = await payingHold();
    await w.get(StubProvider).stubAuthorize(await w.intentOf(holdId), {
      delayMs: 3_600_000,
      outcome: 'authorize',
    });
    // The worker was down for ten minutes; the old window plus 2 min is already over.
    w.clock.set(new Date((await payingUntil(holdId)).getTime() + 600_000));
    await sweep();
    expect((await holdOf(holdId)).extended).toBe(true);
    expect((await payingUntil(holdId)).getTime()).toBe(
      w.clock.now().getTime() + show.extendMs,
    );
  });

  it('extends a requires_action hold once, then cancels it', async () => {
    const { seats, holdId, show } = await payingHold();
    await w.db.stubIntent.update({
      where: { id: await w.intentOf(holdId) },
      data: { status: 'requires_action' },
    });
    const first = await payingUntil(holdId);
    w.clock.set(first);
    await sweep();
    expect(await holdOf(holdId)).toMatchObject({
      status: 'paying',
      extended: true,
    });
    const until = await payingUntil(holdId);
    expect(until.getTime()).toBe(first.getTime() + show.extendMs);

    w.clock.set(until);
    await sweep();
    expect((await holdOf(holdId)).status).toBe('cancelled');
    for (const s of await seatRows(seats.map((x) => x.id))) {
      expect(s.status).toBe('free');
    }
  });

  it('frees a hold whose intent is canceled without queueing another cancel', async () => {
    const { seats, holdId } = await payingHold();
    await w.get(StubProvider).cancel(await w.intentOf(holdId));
    await expire(holdId);
    await sweep();
    expect((await holdOf(holdId)).status).toBe('cancelled');
    for (const s of await seatRows(seats.map((x) => x.id))) {
      expect(s.status).toBe('free');
    }
    expect(await cancelQueue.getJob(`cancel-${holdId}`)).toBeFalsy();
  });

  it('frees a declined hold at expiry and cancels its intent', async () => {
    const { seats, holdId } = await payingHold();
    const pi = await w.intentOf(holdId);
    expect(await intentStatus(pi)).toBe('requires_payment_method');
    // A decline leaves the hold alone until the window ends.
    expect(await w.get(FinishService).finish(holdId)).toBe('waiting');
    await expire(holdId);
    await sweep();
    expect((await holdOf(holdId)).status).toBe('cancelled');
    for (const s of await seatRows(seats.map((x) => x.id))) {
      expect(s.status).toBe('free');
    }
    expect(await cancelQueue.getJob(`cancel-${holdId}`)).toBeTruthy();
    await w.get(FinishService).cancelIntent(holdId);
    expect(await intentStatus(pi)).toBe('canceled');
  });

  it('gives no order, capture or ledger row to an authorization that arrives after the cancel', async () => {
    const { holdId } = await payingHold();
    const pi = await w.intentOf(holdId);
    await w.get(StubProvider).stubAuthorize(pi, {
      delayMs: 3_600_000,
      outcome: 'authorize',
    });
    await expire(holdId);
    await sweep();
    await expire(holdId);
    await sweep();
    expect((await holdOf(holdId)).status).toBe('cancelled');
    await w.get(FinishService).cancelIntent(holdId);

    w.clock.advance(3_600_001);
    await w.tick();
    expect(await intentStatus(pi)).toBe('canceled');
    await expect(
      w
        .get(StubProvider)
        .stubAuthorize(pi, { delayMs: 0, outcome: 'authorize' }),
    ).rejects.toThrow();
    expect(await w.get(FinishService).finish(holdId)).toBe('noop');
    expect((await holdOf(holdId)).status).toBe('cancelled');
    expect(await w.db.order.count({ where: { holdId } })).toBe(0);
    expect(await w.db.ledgerEntry.count()).toBe(0);
  });

  it('leaves a held hold that has not expired alone', async () => {
    const { seats, holdId } = await heldHold();
    const ids = seats.map((s) => s.id);
    const until = (await seatRows(ids))[0].heldUntil!;
    w.clock.set(new Date(until.getTime() - 1));
    await sweep();
    expect((await holdOf(holdId)).status).toBe('held');
    for (const s of await seatRows(ids)) expect(s.status).toBe('held');
  });

  it('leaves a paying hold alone before payingUntil', async () => {
    const { seats, holdId } = await payingHold();
    w.clock.set(new Date((await payingUntil(holdId)).getTime() - 1));
    await sweep();
    expect((await holdOf(holdId)).status).toBe('paying');
    for (const s of await seatRows(seats.map((x) => x.id))) {
      expect(s.status).toBe('paying');
    }
  });

  it('sells exactly once when the sweep races a concurrent finish', async () => {
    const { seats, holdId } = await payingHold();
    await w.authorize(holdId);
    await w.tick();
    await expire(holdId);
    await Promise.all([sweep(), w.get(FinishService).finish(holdId)]);
    expect((await holdOf(holdId)).status).toBe('sold');
    expect(await w.db.order.count({ where: { holdId } })).toBe(1);
    const ids = seats.map((s) => s.id);
    for (const s of await seatRows(ids)) expect(s.status).toBe('sold');
    expect(await w.db.ticket.count({ where: { seatId: { in: ids } } })).toBe(2);
  });

  it('re-queues the capture of an order left authorized for over a minute', async () => {
    const captureQueue = makeQueue(QUEUES.capture);
    try {
      const { holdId } = await payingHold(['C-3-01']);
      await w.authorize(holdId);
      await w.tick();
      await w.get(FinishService).finish(holdId);
      const order = await w.db.order.findUniqueOrThrow({ where: { holdId } });
      // The capture job ran out of retries, or the process died before queueing it.
      await (await captureQueue.getJob(`capture-${order.id}`))!.remove();
      const age = (ms: number) =>
        w.db.order.update({
          where: { id: order.id },
          data: { createdAt: new Date(w.clock.now().getTime() - ms) },
        });

      await age(30_000);
      await sweep();
      expect(await captureQueue.getJob(`capture-${order.id}`)).toBeFalsy();

      await age(61_000);
      await sweep();
      expect(await captureQueue.getJob(`capture-${order.id}`)).toBeTruthy();
      expect(await w.get(CaptureJob).run(order.id)).toBe('captured');
      await w.db.ledgerEntry.deleteMany();
    } finally {
      await captureQueue.close();
    }
  });

  it('keeps sweeping the other holds when one retrieve throws', async () => {
    const bad = await payingHold(['C-2-01']);
    const ok = await payingHold(['C-2-02']);
    await w.db.stubIntent.delete({
      where: { id: await w.intentOf(bad.holdId) },
    });
    w.clock.set(await payingUntil(ok.holdId));
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    await sweep();
    expect(logged).toHaveBeenCalledWith(expect.stringContaining(bad.holdId));
    logged.mockRestore();
    expect((await holdOf(ok.holdId)).status).toBe('cancelled');
    expect((await holdOf(bad.holdId)).status).toBe('paying');
    expect((await seatRows([bad.seats[0].id]))[0].status).toBe('paying');
  });
});
