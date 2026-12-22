import { PrismaClient } from '@prisma/client';
import Stripe from 'stripe';
import { addConnectCreate, ConnectJob } from '../src/connect/connect.job';
import { ConnectService } from '../src/connect/connect.service';
import { CaptureRefused } from '../src/pay/payment-provider';
import { StripeProvider } from '../src/pay/stripe.provider';
import { makeQueue, QUEUES } from '../src/queues';
import { bootWorker, flushRedis } from './helpers';

// Talks to real Stripe in test mode, so it only runs when his test key is set.
const key = process.env.STRIPE_SECRET_KEY;
const live = key?.startsWith('sk_test_') ? describe : describe.skip;

live('stripe provider (live, test mode)', () => {
  let provider: StripeProvider;
  let stripe: Stripe;
  beforeAll(() => {
    provider = new StripeProvider(key!);
    stripe = new Stripe(key!, { apiVersion: '2026-11-18.endive' });
  });

  const run = Date.now().toString(36);

  const confirm = (id: string) =>
    stripe.paymentIntents.confirm(id, { payment_method: 'pm_card_visa' });

  it('creates, authorizes, captures with a fee from the balance transaction', async () => {
    const created = await provider.createIntent({
      amountCents: 5800,
      captureMethod: 'manual',
      holdId: `live-${run}-a`,
      idempotencyKey: `pi:hold:live-${run}-a`,
    });
    expect(created.status).toBe('requires_payment_method');
    expect(created.clientSecret).toBeTruthy();

    const again = await provider.createIntent({
      amountCents: 5800,
      captureMethod: 'manual',
      holdId: `live-${run}-a`,
      idempotencyKey: `pi:hold:live-${run}-a`,
    });
    expect(again.id).toBe(created.id);

    await confirm(created.id);
    expect((await provider.retrieve(created.id)).status).toBe(
      'requires_capture',
    );
    expect(await provider.captured(created.id)).toBeNull();

    const captured = await provider.capture(
      created.id,
      `capture:order:live-${run}-a`,
    );
    expect(captured.chargeId).toMatch(/^ch_/);
    expect(captured.feeCents).toBeGreaterThan(0);
    const after = await provider.retrieve(created.id);
    expect(after.status).toBe('succeeded');
    expect(after.chargeId).toBe(captured.chargeId);
    expect(await provider.captured(created.id)).toEqual(captured);
  });

  it('cancels an authorized intent, after which capture is refused', async () => {
    const created = await provider.createIntent({
      amountCents: 4200,
      captureMethod: 'manual',
      holdId: `live-${run}-b`,
      idempotencyKey: `pi:hold:live-${run}-b`,
    });
    await confirm(created.id);
    await provider.cancel(created.id, `cancel:hold:live-${run}-b`);
    expect((await provider.retrieve(created.id)).status).toBe('canceled');
    await expect(
      provider.capture(created.id, `capture:order:live-${run}-b`),
    ).rejects.toBeInstanceOf(CaptureRefused);
  });
});

// Creates a real connected account in the sandbox, so it also needs STRIPE_LIVE=1.
const connectLive =
  key?.startsWith('sk_test_') && process.env.STRIPE_LIVE === '1'
    ? describe
    : describe.skip;

connectLive('connected account (live, test mode)', () => {
  let worker: Awaited<ReturnType<typeof bootWorker>>;
  let db: PrismaClient;
  let queue: ReturnType<typeof makeQueue>;
  let workspaceId: string;

  beforeAll(async () => {
    // Jobs other suites queued must not reach Stripe when this worker starts.
    await flushRedis();
    db = new PrismaClient();
    worker = await bootWorker();
    worker.get(ConnectJob).start();
    queue = makeQueue(QUEUES.connect);
    const ws = await db.workspace.create({
      data: {
        slug: `ws-live-${Date.now().toString(36)}`,
        name: 'live connect',
        isSeeded: false,
      },
    });
    workspaceId = ws.id;
  });

  afterAll(async () => {
    await queue.close();
    const ws = await db.workspace.findUnique({ where: { id: workspaceId } });
    // Whatever happened above, leave no open account behind.
    if (ws?.stripeAccountId && ws.accountStatus !== 'closed') {
      await worker.get(ConnectService).close(workspaceId);
    }
    if (ws?.stripeAccountId) console.log(`closed ${ws.stripeAccountId}`);
    await worker.close();
    await db.workspace.delete({ where: { id: workspaceId } });
    await db.$disconnect();
  });

  it('the job onboards the account, it goes active within 60 s, then closes', async () => {
    await addConnectCreate(queue, workspaceId);
    const started = Date.now();
    let ws = await db.workspace.findUniqueOrThrow({
      where: { id: workspaceId },
    });
    while (ws.accountStatus !== 'active' && Date.now() - started < 60_000) {
      await new Promise((r) => setTimeout(r, 1000));
      ws = await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
    }
    console.log(
      `${ws.stripeAccountId} ${ws.accountStatus} after ${Date.now() - started} ms`,
    );
    expect(ws.stripeAccountId).toMatch(/^acct_/);
    expect(ws.accountStatus).toBe('active');

    // A create that lost its stored id gets the same account back from Stripe.
    await db.workspace.update({
      where: { id: workspaceId },
      data: { stripeAccountId: null, accountStatus: 'none' },
    });
    const connect = worker.get(ConnectService);
    expect(await connect.create(workspaceId)).toBe(ws.stripeAccountId);
    expect(await connect.refresh(workspaceId)).toBe('active');

    await connect.close(workspaceId);
    const stripe = new Stripe(key!, { apiVersion: '2026-11-18.endive' });
    const closed = await stripe.v2.core.accounts.retrieve(ws.stripeAccountId!);
    expect(closed.closed).toBe(true);
    expect(
      (await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } }))
        .accountStatus,
    ).toBe('closed');
  }, 90_000);
});
