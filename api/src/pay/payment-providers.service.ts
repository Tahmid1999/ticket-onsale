import { Injectable } from '@nestjs/common';
import type { Provider } from '@prisma/client';
import type { PaymentProvider } from './payment-provider';
import { StripeProvider } from './stripe.provider';
import { StubProvider } from './stub.provider';

@Injectable()
export class PaymentProviders {
  private stripe?: StripeProvider;

  constructor(private readonly stub: StubProvider) {}

  providerFor(p: Provider): PaymentProvider {
    if (p === 'stub') return this.stub;
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error('STRIPE_SECRET_KEY is not set');
    return (this.stripe ??= new StripeProvider(key));
  }
}
