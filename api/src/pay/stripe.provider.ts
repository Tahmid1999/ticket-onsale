import Stripe from 'stripe';
import {
  CaptureRefused,
  RefundRefused,
  TransferRefused,
  type Intent,
  type IntentStatus,
  type PaymentProvider,
} from './payment-provider';

function toIntent(pi: Stripe.PaymentIntent): Intent {
  const charge = pi.latest_charge;
  return {
    id: pi.id,
    // We create with confirm off; Stripe's "requires_confirmation" means the same thing to us.
    status: (pi.status === 'requires_confirmation'
      ? 'requires_payment_method'
      : pi.status) as IntentStatus,
    amountCents: pi.amount,
    clientSecret: pi.client_secret,
    chargeId: typeof charge === 'string' ? charge : (charge?.id ?? null),
  };
}

export class StripeProvider implements PaymentProvider {
  private readonly stripe: Stripe;

  constructor(secretKey: string) {
    this.stripe = new Stripe(secretKey, { apiVersion: '2026-11-18.endive' });
  }

  async createIntent(a: {
    amountCents: number;
    captureMethod: 'manual' | 'automatic';
    holdId: string;
    workspaceId?: string;
    idempotencyKey: string;
  }) {
    const pi = await this.stripe.paymentIntents.create(
      {
        amount: a.amountCents,
        currency: 'eur',
        capture_method: a.captureMethod,
        allowed_payment_method_types: ['card'],
        metadata: {
          holdId: a.holdId,
          ...(a.workspaceId && { workspaceId: a.workspaceId }),
        },
      },
      { idempotencyKey: a.idempotencyKey },
    );
    return toIntent(pi);
  }

  async retrieve(id: string) {
    const pi = await this.stripe.paymentIntents.retrieve(id, {
      expand: ['latest_charge'],
    });
    return toIntent(pi);
  }

  async captured(id: string) {
    const pi = await this.stripe.paymentIntents.retrieve(id, {
      expand: ['latest_charge.balance_transaction'],
    });
    if (pi.status !== 'succeeded') return null;
    const charge = pi.latest_charge as Stripe.Charge;
    const bt = charge.balance_transaction as Stripe.BalanceTransaction | null;
    // The balance transaction can trail the charge briefly. Throwing makes the job retry
    // rather than record a guessed fee or call a paid order uncaptured.
    if (!bt)
      throw new Error(`charge ${charge.id} has no balance transaction yet`);
    return { chargeId: charge.id, feeCents: bt.fee };
  }

  async capture(id: string, idempotencyKey: string) {
    try {
      const pi = await this.stripe.paymentIntents.capture(
        id,
        { expand: ['latest_charge.balance_transaction'] },
        { idempotencyKey },
      );
      const charge = pi.latest_charge as Stripe.Charge;
      const bt = charge.balance_transaction as Stripe.BalanceTransaction;
      return { chargeId: charge.id, feeCents: bt.fee };
    } catch (e) {
      // Canceled or uncapturable intents will never succeed; anything else (network, 5xx) may.
      if (e instanceof Stripe.errors.StripeInvalidRequestError) {
        throw new CaptureRefused(e.message);
      }
      throw e;
    }
  }

  async refund(chargeId: string, idempotencyKey: string) {
    try {
      const r = await this.stripe.refunds.create(
        { charge: chargeId },
        { idempotencyKey },
      );
      return { refundId: r.id };
    } catch (e) {
      if (e instanceof Stripe.errors.StripeInvalidRequestError) {
        // Past the 24 h idempotency window a retry of a refund that went through lands here.
        if (e.code === 'charge_already_refunded') {
          const list = await this.stripe.refunds.list({
            charge: chargeId,
            limit: 1,
          });
          if (list.data[0]) return { refundId: list.data[0].id };
        }
        throw new RefundRefused(e.message);
      }
      throw e;
    }
  }

  async transfer(a: {
    amountCents: number;
    chargeId: string;
    destination: string | null;
    transferGroup: string;
    idempotencyKey: string;
  }) {
    if (!a.destination) throw new Error('transfer needs a destination account');
    try {
      const t = await this.stripe.transfers.create(
        {
          amount: a.amountCents,
          currency: 'eur',
          destination: a.destination,
          source_transaction: a.chargeId,
          transfer_group: a.transferGroup,
        },
        { idempotencyKey: a.idempotencyKey },
      );
      return { transferId: t.id };
    } catch (e) {
      if (e instanceof Stripe.errors.StripeInvalidRequestError) {
        throw new TransferRefused(e.message);
      }
      throw e;
    }
  }

  async findTransfer(a: {
    chargeId: string;
    destination: string | null;
    transferGroup: string;
  }) {
    const list = this.stripe.transfers.list({
      transfer_group: a.transferGroup,
      ...(a.destination ? { destination: a.destination } : {}),
      limit: 100,
    });
    // One show's group holds every order's transfer; the charge picks out this one.
    for await (const t of list) {
      const source = t.source_transaction;
      const id = typeof source === 'string' ? source : source?.id;
      if (id === a.chargeId) return { transferId: t.id };
    }
    return null;
  }

  async cancel(id: string, idempotencyKey: string) {
    await this.stripe.paymentIntents.cancel(id, {}, { idempotencyKey });
  }
}
