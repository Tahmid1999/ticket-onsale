import Stripe from 'stripe';
import { CaptureRefused } from '../src/pay/payment-provider';
import { StripeProvider } from '../src/pay/stripe.provider';
import './helpers';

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
