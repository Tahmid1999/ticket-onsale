import { LedgerService, LedgerUnbalanced, Line } from './ledger.service';

const svc = new LedgerService(null as never);

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sum = (lines: Line[]) => lines.reduce((n, l) => n + l.amountCents, 0);

describe('captureLines', () => {
  it('posts the four-account capture and sums to zero', () => {
    const lines = svc.captureLines({
      grossCents: 8400,
      platformFeeCents: 336,
      stripeFeeCents: 151,
      workspaceId: 'w1',
      sim: false,
    });
    expect(sum(lines)).toBe(0);
    expect(lines).toEqual([
      { account: 'stripe_balance', workspaceId: null, amountCents: 8249 },
      { account: 'stripe_fees', workspaceId: null, amountCents: 151 },
      { account: 'organizer_payable', workspaceId: 'w1', amountCents: -8064 },
      { account: 'platform_fees', workspaceId: null, amountCents: -336 },
    ]);
  });

  it('uses sim_psp_balance for stub charges', () => {
    const lines = svc.captureLines({
      grossCents: 5800,
      platformFeeCents: 232,
      stripeFeeCents: 112,
      workspaceId: 'w1',
      sim: true,
    });
    const accounts = lines.map((l) => l.account);
    expect(accounts).toContain('sim_psp_balance');
    expect(accounts).not.toContain('stripe_balance');
  });
});

describe('post validation', () => {
  it('rejects unbalanced lines before touching the database', async () => {
    const lines: Line[] = [
      { account: 'stripe_balance', workspaceId: null, amountCents: 100 },
      { account: 'platform_fees', workspaceId: null, amountCents: -99 },
    ];
    await expect(
      svc.post(null as never, { ref: 'ch_1', isSimulated: false, lines }),
    ).rejects.toBeInstanceOf(LedgerUnbalanced);
  });

  it('rejects a repeated account', async () => {
    const lines: Line[] = [
      { account: 'stripe_balance', workspaceId: null, amountCents: 100 },
      { account: 'stripe_balance', workspaceId: null, amountCents: -100 },
    ];
    await expect(
      svc.post(null as never, { ref: 'ch_1', isSimulated: false, lines }),
    ).rejects.toThrow(/repeat an account/);
  });
});

describe('capture property', () => {
  it('500 random captures keep payable = sum(G - P) and a zero total', () => {
    const rnd = mulberry32(20261127);
    const workspaces = ['w1', 'w2', 'w3'];
    const owed: Record<string, number> = {};
    const payable: Record<string, number> = {};
    let total = 0;
    for (let i = 0; i < 500; i++) {
      const gross = 100 + Math.floor(rnd() * 100000);
      const platformFee = Math.round(gross * 0.04);
      const ws = workspaces[Math.floor(rnd() * workspaces.length)];
      const lines = svc.captureLines({
        grossCents: gross,
        platformFeeCents: platformFee,
        stripeFeeCents: Math.round(gross * 0.015) + 25,
        workspaceId: ws,
        sim: rnd() < 0.5,
      });
      owed[ws] = (owed[ws] ?? 0) + gross - platformFee;
      for (const l of lines) {
        total += l.amountCents;
        if (l.account === 'organizer_payable')
          payable[ws] = (payable[ws] ?? 0) + l.amountCents;
      }
    }
    for (const ws of workspaces) expect(-payable[ws]).toBe(owed[ws]);
    expect(total).toBe(0);
  });
});

describe('refundLines and payoutLines', () => {
  it('refund sums to zero and reverses the capture except the Stripe fee', () => {
    const lines = svc.refundLines({
      grossCents: 8400,
      platformFeeCents: 336,
      workspaceId: 'w1',
      sim: false,
    });
    expect(sum(lines)).toBe(0);
    expect(lines).toEqual([
      { account: 'stripe_balance', workspaceId: null, amountCents: -8400 },
      { account: 'organizer_payable', workspaceId: 'w1', amountCents: 8064 },
      { account: 'platform_fees', workspaceId: null, amountCents: 336 },
    ]);
  });

  it('payout sums to zero and uses the simulated balance for stub money', () => {
    const lines = svc.payoutLines({
      amountCents: 8064,
      workspaceId: 'w1',
      sim: true,
    });
    expect(sum(lines)).toBe(0);
    expect(lines).toEqual([
      { account: 'organizer_payable', workspaceId: 'w1', amountCents: 8064 },
      { account: 'sim_psp_balance', workspaceId: null, amountCents: -8064 },
    ]);
  });

  it('500 random sequences leave payable and fees as the open orders say', () => {
    const rnd = mulberry32(20261219);
    for (let run = 0; run < 500; run++) {
      const orders = Array.from({ length: 1 + Math.floor(rnd() * 8) }, () => {
        const gross = 100 + Math.floor(rnd() * 100000);
        return {
          gross,
          fee: Math.round(gross * 0.04),
          state: 'captured',
        };
      });
      const ledger: Record<string, number> = {};
      const add = (lines: Line[]) =>
        lines.forEach((l) => {
          ledger[l.account] = (ledger[l.account] ?? 0) + l.amountCents;
        });
      for (const o of orders) {
        const sim = rnd() < 0.5;
        add(
          svc.captureLines({
            grossCents: o.gross,
            platformFeeCents: o.fee,
            stripeFeeCents: Math.round(o.gross * 0.015) + 25,
            workspaceId: 'ws',
            sim,
          }),
        );
        const r = rnd();
        // A payout closes refunds, so each order takes at most one of the two.
        if (r < 0.35) {
          o.state = 'refunded';
          add(
            svc.refundLines({
              grossCents: o.gross,
              platformFeeCents: o.fee,
              workspaceId: 'ws',
              sim,
            }),
          );
        } else if (r < 0.7) {
          o.state = 'paid';
          add(
            svc.payoutLines({
              amountCents: o.gross - o.fee,
              workspaceId: 'ws',
              sim,
            }),
          );
        }
      }
      const open = orders.filter((o) => o.state === 'captured');
      const kept = orders.filter((o) => o.state !== 'refunded');
      expect(0 - (ledger.organizer_payable ?? 0)).toBe(
        open.reduce((n, o) => n + o.gross - o.fee, 0),
      );
      expect(0 - (ledger.platform_fees ?? 0)).toBe(
        kept.reduce((n, o) => n + o.fee, 0),
      );
    }
  });
});
