import Stripe from 'stripe';
import { PayWorkers } from '../src/pay/pay-workers';
import { PayWorld } from './pay-world';

// These run through the real BullMQ workers: webhook -> finish -> capture.
describe('webhook inbox', () => {
  const w = new PayWorld();

  beforeAll(async () => {
    await w.start();
    w.get(PayWorkers).start();
  }, 30_000);
  afterAll(() => w.stop());
  afterEach(() => w.toApi());

  async function payingHold(labels: string[]) {
    const { show, byLabel } = await w.show();
    const f = await w.fan();
    const seats = labels.map(byLabel);
    const holdId = await w.take(
      f,
      show.id,
      seats.map((s) => s.id),
    );
    expect((await w.pay(f, holdId)).status).toBe(201);
    return { f, seats, holdId };
  }

  const captured = (holdId: string) =>
    w.until(() =>
      w.db.order.findFirst({ where: { holdId, payment: 'captured' } }),
    );

  const allProcessed = (objectId: string, n: number) =>
    w.until(async () => {
      const rows = await w.db.stripeEvent.findMany({ where: { objectId } });
      return rows.length === n && rows.every((r) => r.processedAt)
        ? rows
        : null;
    });

  async function expectSoldOnce(holdId: string, seatIds: string[]) {
    expect(await w.db.order.count({ where: { holdId } })).toBe(1);
    const order = await w.db.order.findUniqueOrThrow({ where: { holdId } });
    expect(order.payment).toBe('captured');
    expect(await w.db.ticket.count({ where: { orderId: order.id } })).toBe(
      seatIds.length,
    );
    for (const s of await w.db.seat.findMany({
      where: { id: { in: seatIds } },
    })) {
      expect(s.status).toBe('sold');
    }
    const rows = await w.db.ledgerEntry.findMany({
      where: { ref: order.chargeId! },
    });
    expect(new Set(rows.map((r) => r.txnId)).size).toBe(1);
    expect(rows).toHaveLength(4);
    await w.expectBalanced();
  }

  it('takes a sale from the stub webhook to a captured order', async () => {
    const { seats, holdId } = await payingHold(['C-1-01', 'C-1-02']);
    const pi = await w.authorize(holdId);
    // The ticker posts amount_capturable_updated to the API's /stripe/webhook.
    await w.tick();
    await captured(holdId);
    // Capture queued a succeeded event; it must find the money already recorded.
    await w.tick();
    const events = await allProcessed(pi, 2);
    expect(Object.fromEntries(events.map((e) => [e.type, e.result]))).toEqual({
      'payment_intent.amount_capturable_updated': 'finish_sold',
      'payment_intent.succeeded': 'captured',
    });
    expect(events.every((e) => e.source === 'stub')).toBe(true);
    await expectSoldOnce(
      holdId,
      seats.map((s) => s.id),
    );
  });

  it('applies the same event once when it is delivered twice', async () => {
    const { seats, holdId } = await payingHold(['C-2-01']);
    await w.toRecorder();
    const pi = await w.authorize(holdId);
    await w.tick();
    const [e] = w.heldFor(pi);
    const dupes = Number((await w.redis.get('webhook:duplicates')) ?? 0);
    const res = await Promise.all([
      w.send(e.body, e.sig),
      w.send(e.body, e.sig),
    ]);
    expect(res.map((r) => r.status)).toEqual([200, 200]);
    await captured(holdId);
    await allProcessed(pi, 1);
    expect(Number(await w.redis.get('webhook:duplicates'))).toBe(dupes + 1);
    await expectSoldOnce(
      holdId,
      seats.map((s) => s.id),
    );
  });

  it('ends in the same state when succeeded arrives before amount_capturable_updated', async () => {
    const { f, seats, holdId } = await payingHold(['C-3-01', 'C-3-02']);
    await w.toRecorder();
    const pi = await w.authorize(holdId);
    await w.tick();
    // The fan's browser comes back from 3-D Secure before any webhook is delivered.
    expect((await w.call('POST', `/holds/${holdId}/confirmed`, f)).status).toBe(
      202,
    );
    await captured(holdId);
    await w.tick();
    const [authorizedEv, succeededEv] = w.heldFor(pi);
    expect((JSON.parse(succeededEv.body) as { type: string }).type).toBe(
      'payment_intent.succeeded',
    );

    expect((await w.send(succeededEv.body, succeededEv.sig)).status).toBe(200);
    await allProcessed(pi, 1);
    expect((await w.send(authorizedEv.body, authorizedEv.sig)).status).toBe(
      200,
    );
    const events = await allProcessed(pi, 2);
    expect(events.map((e) => e.result).sort()).toEqual([
      'captured',
      'finish_already_sold',
    ]);
    await expectSoldOnce(
      holdId,
      seats.map((s) => s.id),
    );
  });

  it('processes a redelivered event whose first delivery was stored but never queued', async () => {
    const { seats, holdId } = await payingHold(['C-4-01']);
    await w.toRecorder();
    const pi = await w.authorize(holdId);
    await w.tick();
    const [e] = w.heldFor(pi);
    const ev = JSON.parse(e.body) as { id: string; type: string };
    // As if the insert committed and the queue add then failed.
    await w.db.stripeEvent.create({
      data: {
        id: ev.id,
        source: 'stub',
        type: ev.type,
        objectId: pi,
        receivedAt: w.clock.now(),
      },
    });
    expect((await w.send(e.body, e.sig)).status).toBe(200);
    await captured(holdId);
    const [row] = await allProcessed(pi, 1);
    expect(row.result).toBe('finish_sold');
    await expectSoldOnce(
      holdId,
      seats.map((s) => s.id),
    );
  });

  it('refuses a bad or missing signature with 400 and stores nothing', async () => {
    const body = JSON.stringify({
      id: 'evt_forged',
      type: 'payment_intent.amount_capturable_updated',
      data: { object: { id: 'pi_stub_forged' } },
    });
    const wrong = Stripe.webhooks.generateTestHeaderString({
      payload: body,
      secret: 'whsec_not_ours',
    });
    expect((await w.send(body, wrong)).status).toBe(400);
    expect((await w.send(body, 't=1,v1=00')).status).toBe(400);
    const res = await fetch('http://127.0.0.1:4130/stripe/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });
    expect(res.status).toBe(400);
    expect(await w.db.stripeEvent.count({ where: { id: 'evt_forged' } })).toBe(
      0,
    );
  });

  it('records an event for an intent it does not know and stops', async () => {
    const body = JSON.stringify({
      id: 'evt_unknown_intent',
      type: 'payment_intent.amount_capturable_updated',
      data: { object: { id: 'pi_stub_nobody' } },
    });
    expect((await w.send(body)).status).toBe(200);
    const [ev] = await allProcessed('pi_stub_nobody', 1);
    expect(ev.result).toBe('unknown_intent');
    expect(ev.receivedAt).toEqual(w.clock.now());
  });
});
