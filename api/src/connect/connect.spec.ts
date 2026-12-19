import type { Job } from 'bullmq';
import type Stripe from 'stripe';
import { FixedClock } from '../clock';
import type { PrismaService } from '../prisma.service';
import { CONNECT_CREATE, CONNECT_REFRESH, ConnectJob } from './connect.job';
import { ConnectService } from './connect.service';

const add = jest.fn();
jest.mock('../queues', () => ({
  ...jest.requireActual<object>('../queues'),
  makeQueue: () => ({ add, close: jest.fn() }),
}));

type Ws = {
  id: string;
  createdAt: Date;
  stripeAccountId: string | null;
  accountStatus: string;
};

const CREATED = new Date('2026-12-01T10:00:00Z');

function world(ws: Partial<Ws> = {}) {
  const row: Ws = {
    id: 'ws1',
    createdAt: CREATED,
    stripeAccountId: null,
    accountStatus: 'none',
    ...ws,
  };
  const prisma = {
    workspace: {
      findUniqueOrThrow: jest.fn(() => Promise.resolve({ ...row })),
      update: jest.fn(({ data }: { data: Partial<Ws> }) => {
        Object.assign(row, data);
        return Promise.resolve({ ...row });
      }),
      updateMany: jest.fn(({ data }: { data: Partial<Ws> }) => {
        Object.assign(row, data);
        return Promise.resolve({ count: 1 });
      }),
    },
  };
  let transfers = 'pending';
  const stripe = {
    v2: {
      core: {
        accounts: {
          create: jest.fn(() => Promise.resolve({ id: 'acct_1' })),
          update: jest.fn(() => Promise.resolve({ id: 'acct_1' })),
          retrieve: jest.fn(() =>
            Promise.resolve({
              id: 'acct_1',
              configuration: {
                recipient: {
                  capabilities: {
                    stripe_balance: { stripe_transfers: { status: transfers } },
                  },
                },
              },
            }),
          ),
          close: jest.fn(() => Promise.resolve({ id: 'acct_1' })),
        },
      },
    },
    accounts: {
      createExternalAccount: jest.fn(() => Promise.resolve({ id: 'ba_1' })),
    },
  };
  const service = new ConnectService(
    prisma as unknown as PrismaService,
    stripe as unknown as Stripe,
  );
  return {
    row,
    prisma,
    stripe,
    service,
    setTransfers: (s: string) => (transfers = s),
  };
}

describe('ConnectService', () => {
  it('creates the account with exactly the agreed params', async () => {
    const { stripe, service, row } = world();
    expect(await service.create('ws1', '203.0.113.7')).toBe('acct_1');

    expect(stripe.v2.core.accounts.create).toHaveBeenCalledTimes(1);
    expect(stripe.v2.core.accounts.create.mock.calls[0]).toEqual([
      {
        contact_email: 'organizer@example.com',
        dashboard: 'none',
        identity: {
          country: 'de',
          entity_type: 'individual',
          attestations: {
            terms_of_service: {
              account: { date: '2026-12-01T10:00:00.000Z', ip: '203.0.113.7' },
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
        metadata: { workspaceId: 'ws1' },
      },
      { idempotencyKey: 'acct:ws:ws1' },
    ]);
    expect(stripe.v2.core.accounts.update).toHaveBeenCalledWith('acct_1', {
      defaults: { profile: { business_url: 'https://accessible.stripe.com' } },
    });
    expect(stripe.accounts.createExternalAccount).toHaveBeenCalledWith(
      'acct_1',
      {
        external_account: {
          object: 'bank_account',
          country: 'DE',
          currency: 'eur',
          account_number: 'DE89370400440532013000',
        },
      },
      { idempotencyKey: 'bank:ws:ws1' },
    );
    expect(row).toMatchObject({
      stripeAccountId: 'acct_1',
      accountStatus: 'restricted',
    });
  });

  it('records a fixed ip when the creator ip is missing, and unwraps mapped IPv4', async () => {
    const a = world();
    await a.service.create('ws1');
    const b = world();
    await b.service.create('ws1', '::ffff:198.51.100.4');
    const ipOf = (w: ReturnType<typeof world>) =>
      (
        w.stripe.v2.core.accounts.create.mock.calls[0] as unknown as [
          Stripe.V2.Core.AccountCreateParams,
        ]
      )[0].identity!.attestations!.terms_of_service!.account!.ip;
    expect(ipOf(a)).toBe('127.0.0.1');
    expect(ipOf(b)).toBe('198.51.100.4');
  });

  it('a replayed job creates no second account', async () => {
    const done = world({
      stripeAccountId: 'acct_1',
      accountStatus: 'restricted',
    });
    expect(await done.service.create('ws1', '203.0.113.7')).toBe('acct_1');
    expect(done.stripe.v2.core.accounts.create).not.toHaveBeenCalled();
    expect(done.stripe.accounts.createExternalAccount).not.toHaveBeenCalled();

    // Died after the id was stored but before the bank was added: finish, don't recreate.
    const half = world({ stripeAccountId: 'acct_1' });
    await half.service.create('ws1', '203.0.113.7');
    expect(half.stripe.v2.core.accounts.create).not.toHaveBeenCalled();
    expect(half.stripe.accounts.createExternalAccount).toHaveBeenCalledTimes(1);
    expect(half.row.accountStatus).toBe('restricted');

    // Died before the id was stored: the retry sends the same key and the same body,
    // so Stripe hands back the first account instead of refusing or making another.
    const lost = world();
    lost.prisma.workspace.update.mockRejectedValueOnce(new Error('db down'));
    await expect(lost.service.create('ws1', '203.0.113.7')).rejects.toThrow();
    await lost.service.create('ws1', '203.0.113.7');
    const calls = lost.stripe.v2.core.accounts.create.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
  });

  it('refresh maps stripe_transfers.status', async () => {
    const w = world({ stripeAccountId: 'acct_1', accountStatus: 'restricted' });
    expect(await w.service.refresh('ws1')).toBe('restricted');
    expect(w.stripe.v2.core.accounts.retrieve).toHaveBeenCalledWith('acct_1', {
      include: ['configuration.recipient'],
    });
    expect(w.row.accountStatus).toBe('restricted');
    w.setTransfers('active');
    expect(await w.service.refresh('ws1')).toBe('active');
    expect(w.row.accountStatus).toBe('active');
  });

  it('close closes the recipient configuration and sets closed', async () => {
    const w = world({ stripeAccountId: 'acct_1', accountStatus: 'active' });
    await w.service.close('ws1');
    expect(w.stripe.v2.core.accounts.close).toHaveBeenCalledWith('acct_1', {
      applied_configurations: ['recipient'],
    });
    expect(w.row.accountStatus).toBe('closed');
  });
});

describe('ConnectJob', () => {
  const job = (name: string, data: object) => ({ name, data }) as Job;

  beforeEach(() => add.mockClear());

  it('create schedules a refresh 5 s later', async () => {
    const { service } = world();
    await new ConnectJob(service, new FixedClock()).run(
      job(CONNECT_CREATE, { workspaceId: 'ws1', ip: '203.0.113.7' }),
    );
    expect(add).toHaveBeenCalledWith(
      CONNECT_REFRESH,
      { workspaceId: 'ws1', until: expect.any(Number) as number },
      expect.objectContaining({ delay: 5000 }),
    );
  });

  it('refresh polls until active or the deadline', async () => {
    const w = world({ stripeAccountId: 'acct_1', accountStatus: 'restricted' });
    const clock = new FixedClock();
    const runner = new ConnectJob(w.service, clock);
    const until = clock.now().getTime() + 60_000;
    await runner.run(job(CONNECT_REFRESH, { workspaceId: 'ws1', until }));
    expect(add).toHaveBeenCalledTimes(1);

    w.setTransfers('active');
    await runner.run(job(CONNECT_REFRESH, { workspaceId: 'ws1', until }));
    expect(add).toHaveBeenCalledTimes(1);
    expect(w.row.accountStatus).toBe('active');
  });

  it('create sets the deadline 10 min out on the clock', async () => {
    const { service } = world();
    const clock = new FixedClock();
    await new ConnectJob(service, clock).run(
      job(CONNECT_CREATE, { workspaceId: 'ws1' }),
    );
    expect(add).toHaveBeenCalledWith(
      CONNECT_REFRESH,
      { workspaceId: 'ws1', until: clock.now().getTime() + 10 * 60_000 },
      expect.anything(),
    );
  });

  it('an account still not active when the 10 min run out is marked stuck', async () => {
    const w = world({ stripeAccountId: 'acct_1', accountStatus: 'restricted' });
    const clock = new FixedClock();
    const runner = new ConnectJob(w.service, clock);
    const until = clock.now().getTime() + 10 * 60_000;
    clock.advance(10 * 60_000 - 1);
    await runner.run(job(CONNECT_REFRESH, { workspaceId: 'ws1', until }));
    expect(w.row.accountStatus).toBe('restricted');
    expect(add).toHaveBeenCalledTimes(1);

    clock.advance(1);
    expect(
      await runner.run(job(CONNECT_REFRESH, { workspaceId: 'ws1', until })),
    ).toBe('stuck');
    expect(w.row.accountStatus).toBe('stuck');
    expect(add).toHaveBeenCalledTimes(1);
    // A close that landed meanwhile is not overwritten.
    expect(w.prisma.workspace.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'ws1', accountStatus: { in: ['none', 'restricted'] } },
      data: { accountStatus: 'stuck' },
    });
  });

  it('an account that turns active at the deadline is not stuck', async () => {
    const w = world({ stripeAccountId: 'acct_1', accountStatus: 'restricted' });
    const clock = new FixedClock();
    const until = clock.now().getTime();
    w.setTransfers('active');
    await new ConnectJob(w.service, clock).run(
      job(CONNECT_REFRESH, { workspaceId: 'ws1', until }),
    );
    expect(w.row.accountStatus).toBe('active');
  });
});
