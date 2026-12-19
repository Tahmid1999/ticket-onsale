import { Inject, Injectable, Optional } from '@nestjs/common';
import Stripe from 'stripe';
import { PrismaService } from '../prisma.service';

// Only tests provide it; the app builds its own client from the env key.
export const STRIPE = Symbol('STRIPE');

export type AccountState = 'restricted' | 'active';

// Test mode for good: a live key would onboard real people.
export const connectConfigured = () =>
  !!process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_');

// Stripe's test-mode magic values: the identity and address pass verification at once.
function accountParams(
  workspaceId: string,
  acceptedAt: Date,
  ip: string,
): Stripe.V2.Core.AccountCreateParams {
  return {
    // Stripe refuses a recipient configuration without one; visitors give no email.
    contact_email: 'organizer@example.com',
    dashboard: 'none',
    identity: {
      country: 'de',
      entity_type: 'individual',
      attestations: {
        terms_of_service: {
          account: { date: acceptedAt.toISOString(), ip },
        },
      },
      individual: {
        given_name: 'Test',
        surname: 'Organizer',
        phone: '+4915112345678',
        date_of_birth: { day: 1, month: 1, year: 1901 },
        address: {
          line1: 'address_full_match',
          city: 'Berlin',
          postal_code: '10115',
          country: 'de',
        },
      },
    },
    defaults: {
      responsibilities: {
        fees_collector: 'application',
        losses_collector: 'application',
      },
    },
    configuration: {
      recipient: {
        capabilities: {
          stripe_balance: { stripe_transfers: { requested: true } },
        },
      },
    },
    metadata: { workspaceId },
  };
}

@Injectable()
export class ConnectService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(STRIPE) private stripe?: Stripe,
  ) {}

  private client() {
    if (this.stripe) return this.stripe;
    if (!connectConfigured()) {
      throw new Error('connected accounts need an sk_test_ STRIPE_SECRET_KEY');
    }
    return (this.stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
      apiVersion: '2026-11-18.endive',
    }));
  }

  private async accountOf(workspaceId: string) {
    const ws = await this.prisma.workspace.findUniqueOrThrow({
      where: { id: workspaceId },
    });
    if (!ws.stripeAccountId) throw new Error(`${workspaceId} has no account`);
    return ws.stripeAccountId;
  }

  async create(workspaceId: string, ip?: string): Promise<string> {
    const stripe = this.client();
    const ws = await this.prisma.workspace.findUniqueOrThrow({
      where: { id: workspaceId },
    });
    if (ws.stripeAccountId && ws.accountStatus !== 'none') {
      return ws.stripeAccountId;
    }
    let id = ws.stripeAccountId;
    if (!id) {
      // A retry must send the same body under the same key, or Stripe refuses it, so the
      // terms date is the workspace's creation (when the visitor accepted), not now.
      const acct = await stripe.v2.core.accounts.create(
        accountParams(
          workspaceId,
          ws.createdAt,
          ip?.replace(/^::ffff:/, '') || '127.0.0.1',
        ),
        { idempotencyKey: `acct:ws:${workspaceId}` },
      );
      id = acct.id;
      await this.prisma.workspace.update({
        where: { id: workspaceId },
        data: { stripeAccountId: id },
      });
    }
    await stripe.v2.core.accounts.update(id, {
      defaults: { profile: { business_url: 'https://accessible.stripe.com' } },
    });
    await stripe.accounts.createExternalAccount(
      id,
      {
        external_account: {
          object: 'bank_account',
          country: 'DE',
          currency: 'eur',
          account_number: 'DE89370400440532013000',
        },
      },
      { idempotencyKey: `bank:ws:${workspaceId}` },
    );
    await this.prisma.workspace.update({
      where: { id: workspaceId },
      data: { accountStatus: 'restricted' },
    });
    return id;
  }

  async refresh(workspaceId: string): Promise<AccountState> {
    const id = await this.accountOf(workspaceId);
    const acct = await this.client().v2.core.accounts.retrieve(id, {
      include: ['configuration.recipient'],
    });
    const status =
      acct.configuration?.recipient?.capabilities?.stripe_balance
        ?.stripe_transfers?.status === 'active'
        ? 'active'
        : 'restricted';
    // A close that landed meanwhile wins.
    await this.prisma.workspace.updateMany({
      where: { id: workspaceId, accountStatus: { not: 'closed' } },
      data: { accountStatus: status },
    });
    return status;
  }

  // Only from a waiting state: an account that turned active or was closed keeps that.
  async markStuck(workspaceId: string) {
    await this.prisma.workspace.updateMany({
      where: { id: workspaceId, accountStatus: { in: ['none', 'restricted'] } },
      data: { accountStatus: 'stuck' },
    });
  }

  async close(workspaceId: string) {
    const id = await this.accountOf(workspaceId);
    await this.client().v2.core.accounts.close(id, {
      applied_configurations: ['recipient'],
    });
    await this.prisma.workspace.update({
      where: { id: workspaceId },
      data: { accountStatus: 'closed' },
    });
  }
}
