/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment -- response bodies are read as loose JSON */
import { createHash, randomBytes } from 'node:crypto';
import type { INestApplicationContext } from '@nestjs/common';
import type { Role } from '@prisma/client';
import Stripe from 'stripe';
import { LedgerService } from '../src/ledger/ledger.service';
import type {
  IntentStatus,
  PaymentProvider,
} from '../src/pay/payment-provider';
import { PaymentProviders } from '../src/pay/payment-providers.service';
import { PayWorkers } from '../src/pay/pay-workers';
import { StubProvider } from '../src/pay/stub.provider';
import { PrismaService } from '../src/prisma.service';
import type { Bt, Pi } from '../src/recon/recon.service';
import { StripeLister } from '../src/recon/stripe-lister';
import { TEST_ADMIN_PASSWORD } from './env';
import { PayWorld } from './pay-world';

type Json = Record<string, any>;

const SECRET = 'whsec_recon_e2e_only';
const FEE = 154;
const DROP = (ws: string) => `recon:drop-next:${ws}`;

function iter<T>(xs: T[]): AsyncIterable<T> {
  return {
    [Symbol.asyncIterator]() {
      let i = 0;
      return {
        next: () =>
          Promise.resolve(
            i < xs.length
              ? { value: xs[i++], done: false }
              : { value: undefined, done: true },
          ),
      } as AsyncIterator<T>;
    },
  };
}

describe('reconciliation', () => {
  const w = new PayWorld();
  // Real seconds: the ledger's createdAt is the database's clock, not the test clock.
  const since = new Date(Date.now() - 3_600_000);
  const now = () => Math.floor(Date.now() / 1000);
  const intents = new Map<string, IntentStatus>();
  let bts: Bt[] = [];
  let pis: Pi[] = [];
  let a: string;
  let b: string;
  let ownerA: string;
  let ownerB: string;
  let managerA: string;
  let admin: string;

  const fakeStripe = {
    createIntent: jest.fn((x: { holdId: string; amountCents: number }) => {
      const id = `pi_fake_${x.holdId}`;
      intents.set(id, 'requires_payment_method');
      return Promise.resolve({
        id,
        status: 'requires_payment_method' as const,
        amountCents: x.amountCents,
        clientSecret: `${id}_secret`,
        chargeId: null,
      });
    }),
    retrieve: jest.fn((id: string) =>
      Promise.resolve({
        id,
        status: intents.get(id) ?? 'canceled',
        amountCents: 0,
        clientSecret: null,
        chargeId: null,
      }),
    ),
    capture: jest.fn((id: string) => {
      intents.set(id, 'succeeded');
      return Promise.resolve({ chargeId: `ch_${id}`, feeCents: FEE });
    }),
    captured: jest.fn((id: string) =>
      Promise.resolve(
        intents.get(id) === 'succeeded'
          ? { chargeId: `ch_${id}`, feeCents: FEE }
          : null,
      ),
    ),
    cancel: jest.fn(() => Promise.resolve()),
  };

  function fakeProviders(app: INestApplicationContext) {
    const providers = app.get(PaymentProviders);
    const stub = app.get(StubProvider);
    jest
      .spyOn(providers, 'providerFor')
      .mockImplementation((p) =>
        p === 'stub' ? stub : (fakeStripe as unknown as PaymentProvider),
      );
  }

  async function member(workspaceId: string, role: Role) {
    const token = randomBytes(32).toString('base64url');
    await w.db.invite.create({
      data: {
        workspaceId,
        role,
        tokenHash: createHash('sha256').update(token).digest('hex'),
        expiresAt: new Date('2027-06-01T00:00:00Z'),
      },
    });
    const res = await w.call('POST', '/org/join', undefined, {}, { token });
    expect(res.status).toBe(201);
    return res.headers.get('set-cookie')!.split(';')[0];
  }

  const as = (cookie: string, method: string, path: string) =>
    w.call(method, path, undefined, { cookie });

  // Runs a second apart, so "latest" never has to pick between equal start times.
  async function run() {
    w.clock.advance(1000);
    const res = await as(admin, 'POST', '/org/recon/run');
    expect(res.status).toBe(201);
    return (await res.json()) as Json;
  }

  async function latest(cookie: string) {
    const res = await as(cookie, 'GET', '/org/recon/latest');
    expect(res.status).toBe(200);
    return ((await res.json()) as Json).run as Json;
  }

  function stripeEvent(pi: string, meta: Record<string, string>) {
    const body = JSON.stringify({
      id: `evt_${randomBytes(6).toString('hex')}`,
      object: 'event',
      type: 'payment_intent.amount_capturable_updated',
      data: { object: { id: pi, object: 'payment_intent', metadata: meta } },
    });
    return w.send(
      body,
      Stripe.webhooks.generateTestHeaderString({
        payload: body,
        secret: SECRET,
      }),
    );
  }

  // Balance transactions that agree with every real ledger line posted so far.
  async function mirrorLedger(): Promise<Bt[]> {
    const rows = await w.db.ledgerEntry.findMany({
      where: { account: 'stripe_balance', isSimulated: false },
    });
    return rows.map((r) => ({
      id: `txn_${r.ref}`,
      type: r.ref.startsWith('re_')
        ? 'refund'
        : r.ref.startsWith('tr_')
          ? 'transfer'
          : 'charge',
      source: r.ref,
      net: r.amountCents,
      created: now(),
    }));
  }

  beforeAll(async () => {
    await w.start();
    w.get(PayWorkers).start();
    process.env.STRIPE_WEBHOOK_SECRET = SECRET;
    process.env.RECON_SINCE = since.toISOString();
    process.env.PAY_PROVIDER_FOR_HUMANS = 'stripe';
    fakeProviders(w.api);
    fakeProviders(w.worker);
    const lister = w.api.get(StripeLister);
    jest
      .spyOn(lister, 'balanceTransactions')
      .mockImplementation(() => iter(bts));
    jest.spyOn(lister, 'paymentIntents').mockImplementation(() => iter(pis));

    a = (await w.db.workspace.findUniqueOrThrow({ where: { slug: 'w' } })).id;
    b = (
      await w.db.workspace.create({
        data: { slug: 'recon-b', name: 'B', isSeeded: false },
      })
    ).id;
    ownerA = await member(a, 'owner');
    managerA = await member(a, 'manager');
    ownerB = await member(b, 'owner');
    const login = await w.call(
      'POST',
      '/ops/login',
      undefined,
      {},
      { password: TEST_ADMIN_PASSWORD },
    );
    expect(login.status).toBe(201);
    admin = login.headers.get('set-cookie')!.split(';')[0];
  });
  afterAll(() => w.stop());

  it('refuses to run without RECON_SINCE', async () => {
    delete process.env.RECON_SINCE;
    try {
      const res = await as(admin, 'POST', '/org/recon/run');
      expect(res.status).toBe(409);
      expect(((await res.json()) as Json).code).toBe('recon_since_unset');
    } finally {
      process.env.RECON_SINCE = since.toISOString();
    }
  });

  it('lets only a platform admin run it, and owners and managers read it', async () => {
    expect((await w.call('POST', '/org/recon/run')).status).toBe(401);
    expect((await as(ownerA, 'POST', '/org/recon/run')).status).toBe(401);
    expect((await w.call('GET', '/org/recon/latest')).status).toBe(401);
    expect((await as(managerA, 'GET', '/org/recon/latest')).status).toBe(200);
    const door = await member(a, 'door');
    expect((await as(door, 'GET', '/org/recon/latest')).status).toBe(403);
  });

  it('lets only an owner set the drop flag, for their own workspace', async () => {
    const no = await as(managerA, 'POST', '/org/demo/lose-next-webhook');
    expect(no.status).toBe(403);
    expect(await w.redis.exists(DROP(a))).toBe(0);
    expect((await w.call('POST', '/org/demo/lose-next-webhook')).status).toBe(
      401,
    );
    const ok = await as(ownerA, 'POST', '/org/demo/lose-next-webhook');
    expect(ok.status).toBe(201);
    const ttl = await w.redis.ttl(DROP(a));
    expect(ttl).toBeGreaterThan(590);
    expect(ttl).toBeLessThanOrEqual(600);
    expect(await w.redis.exists(DROP(b))).toBe(0);
    await w.redis.del(DROP(a));
  });

  it("drops the next event of the flagged workspace only, once; B's events are untouched", async () => {
    expect(
      (await as(ownerA, 'POST', '/org/demo/lose-next-webhook')).status,
    ).toBe(201);
    const stored = (pi: string) =>
      w.db.stripeEvent.count({ where: { objectId: pi } });

    expect(
      (await stripeEvent('pi_b_1', { holdId: 'h_b', workspaceId: b })).status,
    ).toBe(200);
    expect(await stored('pi_b_1')).toBe(1);
    expect(await w.redis.exists(DROP(a))).toBe(1);

    // A bad signature is refused before the flag is looked at.
    const forged = await w.send(
      JSON.stringify({ id: 'evt_x', data: { object: { id: 'pi_a_0' } } }),
      'nope',
    );
    expect(forged.status).toBe(400);
    expect(await w.redis.exists(DROP(a))).toBe(1);

    const [first, second] = await Promise.all([
      stripeEvent('pi_a_1', { holdId: 'h_a1', workspaceId: a }),
      stripeEvent('pi_a_2', { holdId: 'h_a2', workspaceId: a }),
    ]);
    expect([first.status, second.status]).toEqual([200, 200]);
    // One of the two racing events was dropped, never both.
    expect((await stored('pi_a_1')) + (await stored('pi_a_2'))).toBe(1);
    expect(await w.redis.exists(DROP(a))).toBe(0);

    expect(
      (await stripeEvent('pi_a_3', { holdId: 'h_a3', workspaceId: a })).status,
    ).toBe(200);
    expect(await stored('pi_a_3')).toBe(1);
  });

  // Ledger-posting tests from here on.

  it('counts matched, missing and mismatched lines; sim rows and old objects stay out', async () => {
    const ledger = w.api.get(LedgerService);
    const prisma = w.api.get(PrismaService);
    await prisma.$transaction(async (tx) => {
      const capture = (ref: string, ws: string, sim = false) =>
        ledger.post(tx, {
          ref,
          isSimulated: sim,
          lines: ledger.captureLines({
            grossCents: 3500,
            platformFeeCents: 140,
            stripeFeeCents: FEE,
            workspaceId: ws,
            sim,
          }),
        });
      await capture('ch_a_match', a);
      await capture('ch_a_off', a);
      await capture('ch_b_nostripe', b);
      await capture('ch_stub_recon', a, true);
      await ledger.post(tx, {
        ref: 're_a_match',
        isSimulated: false,
        lines: ledger.refundLines({
          grossCents: 3500,
          platformFeeCents: 140,
          workspaceId: a,
          sim: false,
        }),
      });
      await ledger.post(tx, {
        ref: 'tr_b_match',
        isSimulated: false,
        lines: ledger.payoutLines({
          amountCents: 3360,
          workspaceId: b,
          sim: false,
        }),
      });
    });
    const t = now();
    const old = Math.floor(since.getTime() / 1000) - 2 * 86_400;
    bts = [
      {
        id: 'txn_1',
        type: 'charge',
        source: 'ch_a_match',
        net: 3346,
        created: t,
      },
      {
        id: 'txn_2',
        type: 'refund',
        source: 're_a_match',
        net: -3500,
        created: t,
      },
      {
        id: 'txn_3',
        type: 'transfer',
        source: 'tr_b_match',
        net: -3360,
        created: t,
      },
      {
        id: 'txn_4',
        type: 'charge',
        source: 'ch_a_off',
        net: 3300,
        created: t,
      },
      {
        id: 'txn_5',
        type: 'charge',
        source: 'ch_nobody',
        net: 1000,
        created: t,
      },
      { id: 'txn_6', type: 'stripe_fee', source: null, net: -200, created: t },
      { id: 'txn_7', type: 'adjustment', source: 'adj_1', net: 50, created: t },
      {
        id: 'txn_8',
        type: 'charge',
        source: 'ch_before_cutoff',
        net: 999,
        created: old,
      },
    ];
    pis = [];

    const out = await run();
    expect(out).toMatchObject({
      matched: 3,
      mismatched: 1,
      missingInLedger: 1,
      missingInStripe: 1,
      healed: 0,
      ok: false,
    });
    expect(out.items.otherCents).toBe(-150);
    const refs = (out.items.list as Json[]).map((i) => i.ref as string);
    expect(refs.sort()).toEqual(['ch_a_off', 'ch_b_nostripe', 'ch_nobody']);
    expect(JSON.stringify(out)).not.toContain('ch_stub_recon');
    expect(JSON.stringify(out)).not.toContain('ch_before_cutoff');

    // Platform-wide counts for everyone, items only for the caller's workspace.
    const forA = await latest(ownerA);
    expect(forA).toMatchObject({ matched: 3, mismatched: 1, ok: false });
    expect(forA.items).toEqual([
      expect.objectContaining({
        kind: 'mismatch',
        ref: 'ch_a_off',
        workspaceId: a,
      }),
    ]);
    const forB = await latest(ownerB);
    expect(forB.items).toEqual([
      expect.objectContaining({
        kind: 'missing_in_stripe',
        ref: 'ch_b_nostripe',
        workspaceId: b,
      }),
    ]);
  });

  it('heals a dropped webhook: one order, one capture, one ledger txn; a second run heals nothing', async () => {
    const { show, byLabel } = await w.show();
    const f = await w.fan();
    const seats = [byLabel('C-5-01'), byLabel('C-5-02')];
    const holdId = await w.take(
      f,
      show.id,
      seats.map((s) => s.id),
    );
    expect((await w.pay(f, holdId)).status).toBe(201);
    const pi = await w.intentOf(holdId);
    expect(fakeStripe.createIntent).toHaveBeenCalledWith(
      expect.objectContaining({ holdId, workspaceId: a }),
    );
    intents.set(pi, 'requires_capture');

    expect(
      (await as(ownerA, 'POST', '/org/demo/lose-next-webhook')).status,
    ).toBe(201);
    expect((await stripeEvent(pi, { holdId, workspaceId: a })).status).toBe(
      200,
    );
    expect(await w.db.stripeEvent.count({ where: { objectId: pi } })).toBe(0);
    expect(await w.db.order.count({ where: { holdId } })).toBe(0);

    // The earlier test's lines now agree with Stripe, so only this sale is left to find.
    bts = await mirrorLedger();
    pis = [
      {
        id: pi,
        status: 'requires_capture',
        created: now(),
        metadata: { holdId, workspaceId: a },
      },
      // Not ours: no such hold. Never healed, never a miss.
      {
        id: 'pi_elsewhere',
        status: 'succeeded',
        created: now(),
        metadata: { holdId: 'h_elsewhere' },
      },
    ];
    const first = await run();
    expect(first).toMatchObject({
      healed: 1,
      missingInLedger: 0,
      missingInStripe: 0,
      mismatched: 0,
      ok: true,
    });
    expect((await latest(ownerA)).items).toEqual([
      expect.objectContaining({ kind: 'healed', ref: pi, workspaceId: a }),
    ]);
    expect((await latest(ownerB)).items).toEqual([]);

    const order = await w.until(() =>
      w.db.order.findFirst({ where: { holdId, payment: 'captured' } }),
    );
    const rows = await w.db.ledgerEntry.findMany({
      where: { ref: order.chargeId! },
    });
    expect(rows).toHaveLength(4);

    bts = await mirrorLedger();
    intents.set(pi, 'succeeded');
    pis[0].status = 'succeeded';
    const second = await run();
    expect(second).toMatchObject({
      healed: 0,
      matched: first.matched + 1,
      missingInLedger: 0,
      missingInStripe: 0,
      mismatched: 0,
      ok: true,
    });

    expect(await w.db.order.count({ where: { holdId } })).toBe(1);
    expect(fakeStripe.capture).toHaveBeenCalledTimes(1);
    const after = await w.db.ledgerEntry.findMany({
      where: { ref: order.chargeId! },
    });
    expect(new Set(after.map((r) => r.txnId)).size).toBe(1);
    expect(after).toHaveLength(4);
    await w.expectBalanced();
  });
});
