import { productionEnvProblems, reconSince } from '../env';
import { StripeProvider } from '../pay/stripe.provider';
import { reconcile, reconWindow, type Bt } from './recon.service';

const SINCE = new Date('2026-12-20T00:00:00Z');
const at = (d: Date, ms = 0) => Math.floor((d.getTime() + ms) / 1000);
const HOUR = 3_600_000;

const bt = (source: string, type: string, net: number, ms = HOUR): Bt => ({
  id: `txn_${source}`,
  type,
  source,
  net,
  created: at(SINCE, ms),
});

const row = (ref: string, amountCents: number, ms = HOUR) => ({
  ref,
  amountCents,
  createdAt: new Date(SINCE.getTime() + ms),
});

describe('reconcile', () => {
  it('matches charge, refund and transfer by source id and net', () => {
    const out = reconcile({
      since: SINCE,
      bts: [
        bt('ch_1', 'charge', 3500 - 154),
        bt('re_1', 'refund', -3500),
        bt('pyr_1', 'payment_refund', -1200),
        bt('tr_1', 'transfer', -(3500 - 140)),
      ],
      ledger: [
        row('ch_1', 3346),
        row('re_1', -3500),
        row('pyr_1', -1200),
        row('tr_1', -3360),
      ],
    });
    expect(out).toMatchObject({
      matched: 4,
      missingInLedger: 0,
      missingInStripe: 0,
      mismatched: 0,
      otherCents: 0,
      items: [],
    });
  });

  it('names a Stripe object the ledger lacks, a ledger line Stripe lacks, and a wrong amount', () => {
    const out = reconcile({
      since: SINCE,
      bts: [bt('ch_new', 'charge', 1000), bt('ch_off', 'charge', 3300)],
      ledger: [row('ch_off', 3346), row('tr_gone', -3360)],
    });
    expect(out).toMatchObject({
      matched: 0,
      missingInLedger: 1,
      missingInStripe: 1,
      mismatched: 1,
    });
    expect(out.items).toEqual(
      expect.arrayContaining([
        {
          kind: 'missing_in_ledger',
          ref: 'ch_new',
          type: 'charge',
          stripeCents: 1000,
          ledgerCents: null,
        },
        {
          kind: 'mismatch',
          ref: 'ch_off',
          type: 'charge',
          stripeCents: 3300,
          ledgerCents: 3346,
        },
        {
          kind: 'missing_in_stripe',
          ref: 'tr_gone',
          type: null,
          stripeCents: null,
          ledgerCents: -3360,
        },
      ]),
    );
    expect(out.items).toHaveLength(3);
  });

  it('puts fees and adjustments under otherCents, never as a miss', () => {
    const out = reconcile({
      since: SINCE,
      bts: [
        bt('fee_1', 'stripe_fee', -200),
        bt('adj_1', 'adjustment', 50),
        bt('acf_1', 'application_fee', -30),
      ],
      ledger: [],
    });
    expect(out).toMatchObject({
      matched: 0,
      missingInLedger: 0,
      mismatched: 0,
      otherCents: -180,
      items: [],
    });
  });

  it('ignores an object created before the cutoff', () => {
    const out = reconcile({
      since: SINCE,
      bts: [bt('ch_old', 'charge', 999, -2 * 24 * HOUR)],
      ledger: [row('re_old', -500, -2 * 24 * HOUR)],
    });
    expect(out).toMatchObject({
      matched: 0,
      missingInLedger: 0,
      missingInStripe: 0,
      otherCents: 0,
      items: [],
    });
  });

  // The charge's balance transaction is made at capture, the ledger line a moment later,
  // so a cutoff can fall between the two.
  it('does not call a ledger line missing when its Stripe object is just before the cutoff', () => {
    const out = reconcile({
      since: SINCE,
      bts: [bt('ch_edge', 'charge', 3346, -2000)],
      ledger: [row('ch_edge', 3346, 1000)],
    });
    expect(out).toMatchObject({ missingInStripe: 0, items: [] });
  });
});

describe('reconWindow', () => {
  it('starts at the cutoff on the first run', () => {
    expect(reconWindow(SINCE, null)).toEqual(SINCE);
  });

  it('starts a day before the last good run, never before the cutoff', () => {
    const last = new Date('2026-12-25T03:00:00Z');
    expect(reconWindow(SINCE, last)).toEqual(new Date('2026-12-24T03:00:00Z'));
    expect(reconWindow(SINCE, new Date('2026-12-20T05:00:00Z'))).toEqual(SINCE);
  });
});

describe('RECON_SINCE', () => {
  it('reads an ISO time with a zone, else null', () => {
    expect(reconSince({ RECON_SINCE: '2026-12-20T00:00:00Z' })).toEqual(SINCE);
    expect(reconSince({})).toBeNull();
    expect(reconSince({ RECON_SINCE: 'yesterday' })).toBeNull();
    expect(reconSince({ RECON_SINCE: '2026-12-20T00:00:00' })).toBeNull();
  });

  it('is optional in production but must be an ISO time when set', () => {
    const base = { NODE_ENV: 'production' };
    const problem = 'RECON_SINCE must be an ISO time with a zone';
    expect(productionEnvProblems(base)).not.toContain(problem);
    expect(
      productionEnvProblems({ ...base, RECON_SINCE: '2026-12-20T00:00:00Z' }),
    ).not.toContain(problem);
    expect(productionEnvProblems({ ...base, RECON_SINCE: 'soon' })).toContain(
      problem,
    );
  });
});

describe('StripeProvider.createIntent', () => {
  it('tags the intent with its hold and workspace', async () => {
    const provider = new StripeProvider('sk_test_unit_only');
    const create = jest.fn().mockResolvedValue({
      id: 'pi_1',
      status: 'requires_payment_method',
      amount: 3500,
      client_secret: 'cs_1',
      latest_charge: null,
    });
    (
      provider as unknown as {
        stripe: { paymentIntents: { create: typeof create } };
      }
    ).stripe.paymentIntents.create = create;
    await provider.createIntent({
      amountCents: 3500,
      captureMethod: 'manual',
      holdId: 'hold_1',
      workspaceId: 'ws_1',
      idempotencyKey: 'pi:hold:hold_1',
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: { holdId: 'hold_1', workspaceId: 'ws_1' },
      }),
      { idempotencyKey: 'pi:hold:hold_1' },
    );
  });
});
