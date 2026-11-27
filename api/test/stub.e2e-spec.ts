import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { bootApi, flushRedis, resetDb } from './helpers';
import { PaymentProviders } from '../src/pay/payment-providers.service';

describe('stub authorize route', () => {
  let app: INestApplication;
  let http: Server;
  let intentId: string;
  const botKey = 'bot_e2e_key';

  beforeAll(async () => {
    await resetDb();
    await flushRedis();
    process.env.BOT_KEY = botKey;
    process.env.PAY_PROVIDER_FOR_HUMANS = 'stripe';
    app = await bootApi();
    http = app.getHttpServer() as Server;
    const intent = await app
      .get(PaymentProviders)
      .providerFor('stub')
      .createIntent({
        amountCents: 5800,
        captureMethod: 'manual',
        holdId: 'no-such-hold',
        idempotencyKey: 'pi:hold:e2e',
      });
    intentId = intent.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('refuses callers without the bot key while humans use Stripe', async () => {
    await request(http).post(`/stub/intents/${intentId}/authorize`).expect(403);
    await request(http)
      .post(`/stub/intents/${intentId}/authorize`)
      .set('x-bot-key', 'wrong')
      .expect(403);
  });

  it('404s for an unknown id, including a real Stripe id', async () => {
    for (const id of ['pi_stub_nope', 'pi_3Abc123RealStripeId']) {
      await request(http)
        .post(`/stub/intents/${id}/authorize`)
        .set('x-bot-key', botKey)
        .expect(404);
    }
  });

  it('authorizes once with the key, then 409s', async () => {
    const res = await request(http)
      .post(`/stub/intents/${intentId}/authorize`)
      .set('x-bot-key', botKey)
      .expect(201);
    expect((res.body as { status: string }).status).toBe('processing');
    await request(http)
      .post(`/stub/intents/${intentId}/authorize`)
      .set('x-bot-key', botKey)
      .expect(409);
  });

  it('lets humans through when the stub is their provider', async () => {
    process.env.PAY_PROVIDER_FOR_HUMANS = 'stub';
    const other = await app
      .get(PaymentProviders)
      .providerFor('stub')
      .createIntent({
        amountCents: 4200,
        captureMethod: 'manual',
        holdId: 'no-such-hold',
        idempotencyKey: 'pi:hold:e2e-human',
      });
    await request(http).post(`/stub/intents/${other.id}/authorize`).expect(201);
    process.env.PAY_PROVIDER_FOR_HUMANS = 'stripe';
  });

  it('names a clear error for the Stripe provider without a key', () => {
    const saved = process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_SECRET_KEY;
    expect(() => app.get(PaymentProviders).providerFor('stripe')).toThrow(
      /STRIPE_SECRET_KEY/,
    );
    if (saved) process.env.STRIPE_SECRET_KEY = saved;
  });
});
