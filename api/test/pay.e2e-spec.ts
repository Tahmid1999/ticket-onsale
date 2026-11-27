import { createHash } from 'node:crypto';
import { makeQueue, QUEUES, type QueueName } from '../src/queues';
import { CaptureJob } from '../src/pay/capture.job';
import { CaptureRefused } from '../src/pay/payment-provider';
import { FinishService } from '../src/pay/finish.service';
import { PayQueues } from '../src/pay/pay-queues';
import { StubProvider } from '../src/pay/stub.provider';
import { WebhookJob } from '../src/pay/webhook.job';
import { splitVat } from '../src/money/vat';
import { PayWorld } from './pay-world';

// No BullMQ worker runs in this file: each test runs the job a real worker would pick up,
// after checking it was queued under the right id. webhook.e2e-spec drives the real workers.
describe('pay, finish and capture', () => {
  const w = new PayWorld();
  const queues = Object.values(QUEUES).map((n) => makeQueue(n));
  const queued = (name: QueueName, jobId: string) =>
    queues.find((q) => q.name === name)!.getJob(jobId);

  beforeAll(() => w.start());
  afterAll(async () => {
    await Promise.all(queues.map((q) => q.close()));
    await w.stop();
  });

  async function payingHold(labels = ['C-1-01', 'C-1-02']) {
    const { show, byLabel } = await w.show();
    const f = await w.fan();
    const seats = labels.map(byLabel);
    const holdId = await w.take(
      f,
      show.id,
      seats.map((s) => s.id),
    );
    const paid = await w.pay(f, holdId);
    expect(paid.status).toBe(201);
    return { show, f, seats, holdId, byLabel };
  }

  // Authorization lands and the event is in the inbox, queued for the webhook job.
  async function authorized(holdId: string) {
    const pi = await w.authorize(holdId);
    await w.tick();
    const ev = await w.db.stripeEvent.findFirstOrThrow({
      where: { objectId: pi, type: 'payment_intent.amount_capturable_updated' },
    });
    expect(await queued(QUEUES.webhook, ev.id)).toBeTruthy();
    return { pi, eventId: ev.id };
  }

  const resultOf = async (eventId: string) =>
    (await w.db.stripeEvent.findUniqueOrThrow({ where: { id: eventId } }))
      .result;

  describe('POST /holds/:id/pay', () => {
    it('creates one intent when called twice and moves the hold to paying', async () => {
      const { show, f, seats, holdId } = await payingHold();
      const first = await w.db.hold.findUniqueOrThrow({
        where: { id: holdId },
      });
      const again = await w.pay(f, holdId);
      expect(again.status).toBe(201);
      const intents = await w.db.stubIntent.findMany({ where: { holdId } });
      expect(intents).toHaveLength(1);
      expect(again.body).toEqual({
        clientSecret: `${intents[0].id}_secret_stub`,
        provider: 'stub',
        status: 'requires_payment_method',
      });
      expect(intents[0]).toMatchObject({
        amountCents: 11600,
        captureMethod: 'manual',
      });
      expect(first).toMatchObject({
        status: 'paying',
        paymentIntentId: intents[0].id,
      });
      const rows = await w.db.seat.findMany({ where: { holdId } });
      // heldUntil (now + 8 min) is later than now + 5 min, so it wins.
      for (const s of rows) {
        expect(s.status).toBe('paying');
        expect(s.payingUntil).toEqual(s.heldUntil);
      }
      expect(rows.map((s) => s.id).sort()).toEqual(
        seats.map((s) => s.id).sort(),
      );
      const v = await w.db.show.findUniqueOrThrow({ where: { id: show.id } });
      expect(v.seatVersion).toBe(2);
    });

    it('tells a reloaded page the money is already authorized', async () => {
      const { f, holdId } = await payingHold(['C-5-01']);
      await w.authorize(holdId);
      await w.tick();
      const again = await w.pay(f, holdId);
      expect(again.body).toMatchObject({ status: 'requires_capture' });
    });

    it('gives the paying window five minutes when the hold has less left', async () => {
      const { show, byLabel } = await w.show();
      const f = await w.fan();
      const holdId = await w.take(f, show.id, [byLabel('C-1-01').id]);
      w.clock.advance(6 * 60_000);
      expect((await w.pay(f, holdId)).status).toBe(201);
      const seat = await w.db.seat.findFirstOrThrow({ where: { holdId } });
      expect(seat.payingUntil).toEqual(
        new Date(w.clock.now().getTime() + 5 * 60_000),
      );
    });

    it('refuses with expired once the hold time has passed', async () => {
      const { show, byLabel } = await w.show();
      const f = await w.fan();
      const holdId = await w.take(f, show.id, [byLabel('C-1-01').id]);
      w.clock.advance(8 * 60_000);
      const res = await w.pay(f, holdId);
      expect(res).toEqual({ status: 409, body: { error: 'expired' } });
      expect(await w.db.stubIntent.count({ where: { holdId } })).toBe(0);
    });

    it('refuses with not_active for a released hold', async () => {
      const { show, byLabel } = await w.show();
      const f = await w.fan();
      const holdId = await w.take(f, show.id, [byLabel('C-1-01').id]);
      await w.call('DELETE', `/holds/${holdId}`, f);
      expect(await w.pay(f, holdId)).toEqual({
        status: 409,
        body: { error: 'not_active' },
      });
    });

    it('404s for another fan, an unknown hold and a naive show', async () => {
      const { show, byLabel } = await w.show();
      const f = await w.fan();
      const holdId = await w.take(f, show.id, [byLabel('C-1-01').id]);
      expect((await w.pay(await w.fan(), holdId)).status).toBe(404);
      expect((await w.pay(f, 'nope')).status).toBe(404);
      const naive = await w.show('naive');
      const naiveHold = await w.db.hold.create({
        data: {
          showId: naive.show.id,
          fanId: f.id,
          seatIds: [naive.seats[0].id],
          provider: 'stub',
          status: 'held',
        },
      });
      expect((await w.pay(f, naiveHold.id)).status).toBe(404);
    });

    it('limits new Stripe checkouts per IP but not stub ones', async () => {
      const { show, byLabel } = await w.show();
      const f = await w.fan();
      const holdId = await w.take(f, show.id, [byLabel('C-1-01').id]);
      await w.db.hold.update({
        where: { id: holdId },
        data: { provider: 'stripe' },
      });
      // The window is already full for this caller, whichever form of loopback it arrives as.
      for (const ip of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) {
        const h = createHash('sha256')
          .update(ip + process.env.COOKIE_SECRET)
          .digest('hex');
        await w.redis.set(`lim:checkout:${h}`, '10', 'PX', 60_000);
      }
      expect((await w.pay(f, holdId)).status).toBe(429);
      await w.db.hold.update({
        where: { id: holdId },
        data: { provider: 'stub' },
      });
      expect((await w.pay(f, holdId)).status).toBe(201);
      await w.redis.del(...(await w.redis.keys('lim:checkout:*')));
    });
  });

  it('POST /holds/:id/confirmed queues finish for the owner only', async () => {
    const { f, holdId } = await payingHold();
    expect(
      (await w.call('POST', `/holds/${holdId}/confirmed`, await w.fan()))
        .status,
    ).toBe(404);
    expect((await w.call('POST', `/holds/${holdId}/confirmed`, f)).status).toBe(
      202,
    );
    expect(await queued(QUEUES.finish, `finish-${holdId}`)).toBeTruthy();
  });

  it('sells in one transaction and writes the ledger only after capture', async () => {
    const { show, f, seats, holdId } = await payingHold();
    const { eventId } = await authorized(holdId);
    // An earlier trigger's finish job still holds the jobId; BullMQ would drop a second
    // add, so the webhook job has to finish the sale itself.
    await w.api.get(PayQueues).finish(holdId);
    expect(await queued(QUEUES.finish, `finish-${holdId}`)).toBeTruthy();
    await w.get(WebhookJob).run(eventId);
    expect(await resultOf(eventId)).toBe('finish_sold');

    const order = await w.db.order.findUniqueOrThrow({
      where: { holdId },
      include: { lines: true, tickets: true },
    });
    expect(order).toMatchObject({
      workspaceId: show.workspaceId,
      fanId: f.id,
      totalCents: 11600,
      platformFeeCents: 464,
      payment: 'authorized',
      chargeId: null,
      isSimulated: true,
    });
    const vat = splitVat(5800, 700);
    expect(order.lines.map((l) => ({ ...l, id: 0, orderId: 0 }))).toEqual(
      expect.arrayContaining(
        seats.map((s) => ({
          id: 0,
          orderId: 0,
          seatId: s.id,
          grossCents: 5800,
          vatBps: 700,
          ...vat,
        })),
      ),
    );
    expect(order.tickets.map((t) => t.seatId).sort()).toEqual(
      seats.map((s) => s.id).sort(),
    );
    for (const s of await w.db.seat.findMany({ where: { holdId } })) {
      expect(s).toMatchObject({ status: 'sold', payingUntil: null });
    }
    expect(
      (await w.db.hold.findUniqueOrThrow({ where: { id: holdId } })).status,
    ).toBe('sold');
    // Sold but not captured: no money has moved yet, so no ledger rows either.
    expect((await w.ledger()).rows).toHaveLength(0);
    expect(await queued(QUEUES.capture, `capture-${order.id}`)).toBeTruthy();

    // A second trigger for the same hold changes nothing.
    expect(await w.get(FinishService).finish(holdId)).toBe('already_sold');
    expect(await w.db.order.count({ where: { holdId } })).toBe(1);

    await w.get(CaptureJob).run(order.id);
    const done = await w.db.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(done.payment).toBe('captured');
    expect(done.chargeId).toMatch(/^ch_stub_/);
    const { rows, txns } = await w.ledger();
    expect(txns.size).toBe(1);
    const fee = Math.round(11600 * 0.015) + 25;
    expect(
      Object.fromEntries(rows.map((r) => [r.account, r.amountCents])),
    ).toEqual({
      sim_psp_balance: 11600 - fee,
      stripe_fees: fee,
      organizer_payable: -(11600 - 464),
      platform_fees: -464,
    });
    expect(rows.every((r) => r.ref === done.chargeId && r.isSimulated)).toBe(
      true,
    );
    await w.expectBalanced();

    const kinds = (await w.settleHood())
      .filter((e) => e.show === show.id)
      .map((e) => e.kind);
    expect(kinds).toEqual(
      expect.arrayContaining(['pay.started', 'finish.sold', 'capture.ok']),
    );
    expect(JSON.stringify(w.hood)).not.toContain(f.id);
    await w.db.ledgerEntry.deleteMany();
  });

  it('cancels the authorization when another fan has one of the seats', async () => {
    const { show, seats, holdId } = await payingHold();
    // As if the seat had been freed by mistake and taken again: finish must not trust the hold.
    await w.db.seat.update({
      where: { id: seats[1].id },
      data: {
        status: 'free',
        holdId: null,
        heldUntil: null,
        payingUntil: null,
      },
    });
    const other = await w.fan();
    const otherHold = await w.take(other, show.id, [seats[1].id]);
    const { pi } = await authorized(holdId);

    expect(await w.get(FinishService).finish(holdId)).toBe('lost');
    expect(
      (await w.db.hold.findUniqueOrThrow({ where: { id: holdId } })).status,
    ).toBe('cancelled');
    expect(
      await w.db.seat.findUniqueOrThrow({ where: { id: seats[0].id } }),
    ).toMatchObject({
      status: 'free',
      holdId: null,
      payingUntil: null,
    });
    expect(
      await w.db.seat.findUniqueOrThrow({ where: { id: seats[1].id } }),
    ).toMatchObject({
      status: 'held',
      holdId: otherHold,
    });
    expect(await w.db.order.count({ where: { holdId } })).toBe(0);
    expect(await queued(QUEUES.cancel, `cancel-${holdId}`)).toBeTruthy();

    await w.get(FinishService).cancelIntent(holdId);
    expect((await w.get(StubProvider).retrieve(pi)).status).toBe('canceled');
    expect((await w.ledger()).rows).toHaveLength(0);
    expect(
      (await w.settleHood()).some(
        (e) => e.kind === 'finish.lost' && e.show === show.id,
      ),
    ).toBe(true);
  });

  it('cancels the authorization when the hold was already given up', async () => {
    const { show, seats, holdId } = await payingHold(['C-1-05']);
    await w.db.hold.update({
      where: { id: holdId },
      data: { status: 'cancelled' },
    });
    await w.db.seat.update({
      where: { id: seats[0].id },
      data: {
        status: 'free',
        holdId: null,
        heldUntil: null,
        payingUntil: null,
      },
    });
    await w.take(await w.fan(), show.id, [seats[0].id]);
    const { pi } = await authorized(holdId);

    expect(await w.get(FinishService).finish(holdId)).toBe('gone');
    expect(await queued(QUEUES.cancel, `cancel-${holdId}`)).toBeTruthy();
    await w.get(FinishService).cancelIntent(holdId);
    expect((await w.get(StubProvider).retrieve(pi)).status).toBe('canceled');
    expect(await w.db.order.count({ where: { holdId } })).toBe(0);
    expect((await w.ledger()).rows).toHaveLength(0);
  });

  it('frees the seats when the provider says the intent was canceled', async () => {
    const { seats, holdId } = await payingHold(['C-1-07']);
    const pi = await w.intentOf(holdId);
    await w
      .get(StubProvider)
      .stubAuthorize(pi, { delayMs: 1000, outcome: 'abandon' });
    w.clock.advance(1000);
    await w.tick();
    expect(await w.get(FinishService).finish(holdId)).toBe('freed');
    expect(
      (await w.db.hold.findUniqueOrThrow({ where: { id: holdId } })).status,
    ).toBe('cancelled');
    expect(
      await w.db.seat.findUniqueOrThrow({ where: { id: seats[0].id } }),
    ).toMatchObject({
      status: 'free',
      holdId: null,
    });
  });

  it('keeps the hold paying after a declined card, and a second card still sells', async () => {
    const { f, seats, holdId } = await payingHold(['C-4-01']);
    const pi = await w.intentOf(holdId);
    // Stripe reports a decline as payment_failed and leaves the intent at
    // requires_payment_method, ready for another card.
    const declined = `evt_decline_${pi}`;
    const body = JSON.stringify({
      id: declined,
      object: 'event',
      type: 'payment_intent.payment_failed',
      data: {
        object: {
          id: pi,
          object: 'payment_intent',
          status: 'requires_payment_method',
        },
      },
    });
    expect((await w.send(body)).status).toBe(200);
    await w.get(WebhookJob).run(declined);
    expect(await resultOf(declined)).toBe('finish_waiting');
    // The browser reports back after the decline too.
    expect((await w.call('POST', `/holds/${holdId}/confirmed`, f)).status).toBe(
      202,
    );
    expect(await w.get(FinishService).finish(holdId)).toBe('waiting');
    expect(
      (await w.db.hold.findUniqueOrThrow({ where: { id: holdId } })).status,
    ).toBe('paying');
    expect(
      (await w.db.seat.findUniqueOrThrow({ where: { id: seats[0].id } }))
        .status,
    ).toBe('paying');
    expect((await w.get(StubProvider).retrieve(pi)).status).toBe(
      'requires_payment_method',
    );
    expect(await queued(QUEUES.cancel, `cancel-${holdId}`)).toBeFalsy();

    const { eventId } = await authorized(holdId);
    await w.get(WebhookJob).run(eventId);
    expect(await resultOf(eventId)).toBe('finish_sold');
    expect(
      (await w.db.seat.findUniqueOrThrow({ where: { id: seats[0].id } }))
        .status,
    ).toBe('sold');
    expect(await w.db.order.count({ where: { holdId } })).toBe(1);
  });

  it('leaves a processing intent to the sweeper', async () => {
    const { holdId } = await payingHold(['C-1-09']);
    const pi = await w.intentOf(holdId);
    await w
      .get(StubProvider)
      .stubAuthorize(pi, { delayMs: 60_000, outcome: 'authorize' });
    expect(await w.get(FinishService).finish(holdId)).toBe('waiting');
    expect(
      (await w.db.hold.findUniqueOrThrow({ where: { id: holdId } })).status,
    ).toBe('paying');
  });

  it('records one ledger transaction when the capture response and the succeeded webhook race', async () => {
    const { holdId } = await payingHold(['C-2-01', 'C-2-02', 'C-2-03']);
    const { pi } = await authorized(holdId);
    await w.get(FinishService).finish(holdId);
    const order = await w.db.order.findUniqueOrThrow({ where: { holdId } });
    // The capture call has returned, and the succeeded webhook is already in the inbox.
    const c = await w.get(StubProvider).capture(pi);
    await w.tick();
    const ev = await w.db.stripeEvent.findFirstOrThrow({
      where: { objectId: pi, type: 'payment_intent.succeeded' },
    });
    await Promise.all([
      w.get(FinishService).recordCapture(order.id, c.chargeId, c.feeCents),
      w.get(FinishService).recordCapture(order.id, c.chargeId, c.feeCents),
      w.get(WebhookJob).run(ev.id),
    ]);
    const { rows, txns } = await w.ledger();
    expect(txns.size).toBe(1);
    expect(rows).toHaveLength(4);
    await w.expectBalanced();
    expect(
      (await w.db.order.findUniqueOrThrow({ where: { id: order.id } })).payment,
    ).toBe('captured');
    await w.db.ledgerEntry.deleteMany();
  });

  it('a refused capture marks the order capture_failed, frees the seats and writes no ledger rows', async () => {
    const { show, seats, holdId } = await payingHold(['C-3-01', 'C-3-02']);
    const { pi } = await authorized(holdId);
    await w.get(FinishService).finish(holdId);
    const order = await w.db.order.findUniqueOrThrow({ where: { holdId } });
    // The authorization is gone by the time capture runs (expired, or voided by the bank).
    await w.get(StubProvider).cancel(pi);

    expect(await w.get(CaptureJob).run(order.id)).toBe('capture_failed');
    expect(
      (await w.db.order.findUniqueOrThrow({ where: { id: order.id } })).payment,
    ).toBe('capture_failed');
    expect(await w.db.ticket.count({ where: { orderId: order.id } })).toBe(0);
    for (const s of await w.db.seat.findMany({
      where: { id: { in: seats.map((s) => s.id) } },
    })) {
      expect(s).toMatchObject({
        status: 'free',
        holdId: null,
        heldUntil: null,
        payingUntil: null,
      });
    }
    expect(
      (await w.db.hold.findUniqueOrThrow({ where: { id: holdId } })).status,
    ).toBe('cancelled');
    expect((await w.ledger()).rows).toHaveLength(0);
    expect(await queued(QUEUES.cancel, `cancel-${holdId}`)).toBeTruthy();
    expect(
      (await w.settleHood()).some(
        (e) => e.kind === 'capture.failed' && e.show === show.id,
      ),
    ).toBe(true);

    // The freed seats can be sold again: their old tickets are gone.
    const again = await w.take(await w.fan(), show.id, [seats[0].id]);
    expect(again).toBeTruthy();
  });

  it('keeps the sale when a capture is refused but the money is still authorized', async () => {
    const { seats, holdId } = await payingHold(['C-4-01']);
    await authorized(holdId);
    await w.get(FinishService).finish(holdId);
    const order = await w.db.order.findUniqueOrThrow({ where: { holdId } });
    const refuse = jest
      .spyOn(w.get(StubProvider), 'capture')
      .mockRejectedValueOnce(new CaptureRefused('not capturable right now'));
    try {
      // Thrown, so BullMQ retries it, instead of voiding a paid sale.
      await expect(w.get(CaptureJob).run(order.id)).rejects.toThrow();
    } finally {
      refuse.mockRestore();
    }
    expect(
      (await w.db.order.findUniqueOrThrow({ where: { id: order.id } })).payment,
    ).toBe('authorized');
    expect(await w.db.ticket.count({ where: { orderId: order.id } })).toBe(1);
    expect(
      (await w.db.seat.findUniqueOrThrow({ where: { id: seats[0].id } }))
        .status,
    ).toBe('sold');
    expect(await queued(QUEUES.cancel, `cancel-${holdId}`)).toBeFalsy();

    expect(await w.get(CaptureJob).run(order.id)).toBe('captured');
    await w.expectBalanced();
    await w.db.ledgerEntry.deleteMany();
  });
});
