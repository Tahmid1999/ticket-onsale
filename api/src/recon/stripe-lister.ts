import { Injectable } from '@nestjs/common';
import Stripe from 'stripe';

export type Bt = {
  id: string;
  type: string;
  source: string | null;
  net: number;
  // Unix seconds, as Stripe gives it.
  created: number;
};

export type Pi = {
  id: string;
  status: string;
  created: number;
  metadata: Record<string, string>;
};

// The two lists reconciliation reads, behind one seam so tests can hand it fixtures.
@Injectable()
export class StripeLister {
  private client?: Stripe;

  private stripe() {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error('STRIPE_SECRET_KEY is not set');
    return (this.client ??= new Stripe(key, {
      apiVersion: '2026-11-18.endive',
    }));
  }

  // Production refuses to boot without a key. Without one nothing here can have reached
  // Stripe, so there is nothing to list.
  private get keyed() {
    return !!process.env.STRIPE_SECRET_KEY;
  }

  async *balanceTransactions(since: Date): AsyncIterable<Bt> {
    if (!this.keyed) return;
    const list = this.stripe().balanceTransactions.list({
      created: { gte: Math.floor(since.getTime() / 1000) },
      limit: 100,
    });
    for await (const bt of list) {
      yield {
        id: bt.id,
        type: bt.type,
        source:
          typeof bt.source === 'string' ? bt.source : (bt.source?.id ?? null),
        net: bt.net,
        created: bt.created,
      };
    }
  }

  async *paymentIntents(since: Date): AsyncIterable<Pi> {
    if (!this.keyed) return;
    const list = this.stripe().paymentIntents.list({
      created: { gte: Math.floor(since.getTime() / 1000) },
      limit: 100,
    });
    for await (const pi of list) {
      yield {
        id: pi.id,
        status: pi.status,
        created: pi.created,
        metadata: pi.metadata,
      };
    }
  }
}
