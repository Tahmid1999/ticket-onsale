import { createServer, type Server } from 'http';
import Stripe from 'stripe';
import { FixedClock } from '../src/clock';
import { PrismaService } from '../src/prisma.service';
import {
  CaptureRefused,
  type PaymentProvider,
} from '../src/pay/payment-provider';
import { StubProvider } from '../src/pay/stub.provider';
import { StubTickerJob } from '../src/pay/stub-ticker.job';
import { useTestEnv } from './env';

useTestEnv();

const eventType = (body: string) => (JSON.parse(body) as { type: string }).type;
const SECRET = 'whsec_unit_test';
const authorizeIn = (delayMs: number) =>
  ({ delayMs, outcome: 'authorize' }) as const;

describe('stub provider', () => {
  let prisma: PrismaService;
  let clock: FixedClock;
  let stub: StubProvider & PaymentProvider;
  let ticker: StubTickerJob;
  let server: Server;
  let received: { body: string; sig: string }[];
  let status: number;
  let answers: () => Promise<void>;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    process.env.STUB_WEBHOOK_SECRET = SECRET;
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        received.push({
          body: Buffer.concat(chunks).toString(),
          sig: String(req.headers['stripe-signature']),
        });
        res.statusCode = status;
        void answers().then(() => res.end());
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const addr = server.address() as { port: number };
    process.env.WEBHOOK_URL = `http://127.0.0.1:${addr.port}/stripe/webhook`;
  });

  afterAll(async () => {
    await new Promise((r) => server.close(r));
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.stubIntent.deleteMany();
    received = [];
    status = 200;
    answers = () => Promise.resolve();
    clock = new FixedClock();
    stub = new StubProvider(prisma, clock, Math.random);
    ticker = new StubTickerJob(prisma, clock);
  });

  const create = (
    key = 'pi:hold:h1',
    method: 'manual' | 'automatic' = 'manual',
  ) =>
    stub.createIntent({
      amountCents: 8400,
      captureMethod: method,
      holdId: 'h1',
      idempotencyKey: key,
    });

  it('returns the same intent for the same idempotency key', async () => {
    const a = await create();
    const b = await create();
    expect(b.id).toBe(a.id);
    expect(a.status).toBe('requires_payment_method');
    expect(await prisma.stubIntent.count()).toBe(1);
    expect((await create('pi:hold:h2')).id).not.toBe(a.id);
  });

  it('shows processing until due, then flips and posts one signed event', async () => {
    const i = await create();
    await stub.stubAuthorize(i.id, authorizeIn(2000));
    expect((await stub.retrieve(i.id)).status).toBe('processing');

    await ticker.tick();
    expect(received).toHaveLength(0);

    clock.advance(2000);
    await ticker.tick();
    await ticker.tick();
    expect((await stub.retrieve(i.id)).status).toBe('requires_capture');
    expect(received).toHaveLength(1);

    const event = Stripe.webhooks.constructEvent(
      received[0].body,
      received[0].sig,
      SECRET,
    );
    expect(event.id).toMatch(/^evt_stub_/);
    expect(event.type).toBe('payment_intent.amount_capturable_updated');
    const obj = event.data.object as Stripe.PaymentIntent;
    expect(obj.id).toBe(i.id);
    expect(obj.metadata.holdId).toBe('h1');
    expect(obj.amount).toBe(8400);
  });

  it('retries the event on the next tick when the post fails', async () => {
    const i = await create();
    await stub.stubAuthorize(i.id, authorizeIn(1000));
    clock.advance(1000);
    status = 500;
    await ticker.tick();
    expect(received).toHaveLength(1);
    status = 200;
    await ticker.tick();
    expect(received).toHaveLength(2);
    expect(received[1].body).toBe(received[0].body);
    await ticker.tick();
    expect(received).toHaveLength(2);
  });

  it('posts the other events while one still waits for its answer', async () => {
    for (const key of ['pi:hold:a', 'pi:hold:b', 'pi:hold:c']) {
      await stub.stubAuthorize((await create(key)).id, authorizeIn(1000));
    }
    clock.advance(1000);
    let answer!: () => void;
    const slow = new Promise<void>((r) => (answer = r));
    answers = () => (received.length === 1 ? slow : Promise.resolve());
    const tick = ticker.tick();
    for (let i = 0; i < 100 && received.length < 3; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const sent = received.length;
    answer();
    await tick;
    expect(sent).toBe(3);
  });

  it('posts a long list a few at a time and leaves nothing behind', async () => {
    for (let i = 0; i < 35; i++) {
      const { id } = await create(`pi:hold:${i}`);
      await stub.stubAuthorize(id, authorizeIn(1000));
    }
    clock.advance(1000);
    let open = 0;
    let most = 0;
    answers = async () => {
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, 20));
      open--;
    };
    await ticker.tick();
    expect(new Set(received.map((r) => r.body)).size).toBe(35);
    expect(received).toHaveLength(35);
    expect(most).toBeLessThanOrEqual(10);
  });

  it('automatic intents succeed on their own with a succeeded event', async () => {
    const i = await create('pi:hold:auto', 'automatic');
    await stub.stubAuthorize(i.id, authorizeIn(1000));
    clock.advance(1000);
    await ticker.tick();
    const got = await stub.retrieve(i.id);
    expect(got.status).toBe('succeeded');
    expect(got.chargeId).toMatch(/^ch_stub_/);
    expect(eventType(received[0].body)).toBe('payment_intent.succeeded');
  });

  it('abandon ends canceled with a canceled event', async () => {
    const i = await create();
    await stub.stubAuthorize(i.id, { delayMs: 5000, outcome: 'abandon' });
    clock.advance(5000);
    await ticker.tick();
    expect((await stub.retrieve(i.id)).status).toBe('canceled');
    expect(eventType(received[0].body)).toBe('payment_intent.canceled');
  });

  it('stubAuthorize refuses an intent that is not waiting for a payment method', async () => {
    const i = await create();
    await stub.stubAuthorize(i.id, authorizeIn(1000));
    await expect(stub.stubAuthorize(i.id, authorizeIn(1000))).rejects.toThrow(
      /requires_payment_method/,
    );
  });

  async function authorized() {
    const i = await create();
    await stub.stubAuthorize(i.id, authorizeIn(1000));
    clock.advance(1000);
    await ticker.tick();
    received = [];
    return i;
  }

  it('capture twice with one key returns the same charge and fee formula', async () => {
    const i = await authorized();
    const a = await stub.capture(i.id, 'capture:order:o1');
    const b = await stub.capture(i.id, 'capture:order:o1');
    expect(b).toEqual(a);
    expect(a.chargeId).toMatch(/^ch_stub_/);
    expect(a.feeCents).toBe(Math.round(8400 * 0.015) + 25);
    expect((await stub.retrieve(i.id)).status).toBe('succeeded');
    await ticker.tick();
    expect(received).toHaveLength(1);
    expect(eventType(received[0].body)).toBe('payment_intent.succeeded');
  });

  it('captured is null until capture, then names the same charge and fee', async () => {
    const i = await authorized();
    expect(await stub.captured(i.id)).toBeNull();
    const c = await stub.capture(i.id, 'capture:order:o1');
    expect(await stub.captured(i.id)).toEqual(c);
  });

  it('captured stays null for a canceled intent', async () => {
    const i = await authorized();
    await stub.cancel(i.id, 'cancel:hold:h1');
    expect(await stub.captured(i.id)).toBeNull();
  });

  it('cancel after requires_capture cancels, then capture is refused', async () => {
    const i = await authorized();
    await stub.cancel(i.id, 'cancel:hold:h1');
    expect((await stub.retrieve(i.id)).status).toBe('canceled');
    await expect(stub.capture(i.id, 'capture:order:o1')).rejects.toBeInstanceOf(
      CaptureRefused,
    );
  });

  it('capture before authorization is refused', async () => {
    const i = await create();
    await expect(stub.capture(i.id, 'capture:order:o1')).rejects.toBeInstanceOf(
      CaptureRefused,
    );
  });

  it('refund and transfer return the same id for the same key', async () => {
    const r1 = await stub.refund('ch_stub_x', 'refund:order:o1');
    const r2 = await stub.refund('ch_stub_x', 'refund:order:o1');
    const r3 = await stub.refund('ch_stub_x', 'refund:order:o2');
    expect(r1.refundId).toMatch(/^sim_re_/);
    expect(r2).toEqual(r1);
    expect(r3.refundId).not.toBe(r1.refundId);
    const t = {
      amountCents: 8064,
      chargeId: 'ch_stub_x',
      destination: null,
      transferGroup: 'show:s1',
      idempotencyKey: 'transfer:order:o1',
    };
    const t1 = await stub.transfer(t);
    const t2 = await stub.transfer({ ...t, destination: 'acct_ignored' });
    const t3 = await stub.transfer({
      ...t,
      idempotencyKey: 'transfer:order:o2',
    });
    expect(t1.transferId).toMatch(/^sim_tr_/);
    expect(t2).toEqual(t1);
    expect(t3.transferId).not.toBe(t1.transferId);
  });
});
