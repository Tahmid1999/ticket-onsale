import { INestApplication } from '@nestjs/common';
import { LedgerConflict, LedgerService } from '../src/ledger/ledger.service';
import { PrismaService } from '../src/prisma.service';
import { bootApi, resetDb } from './helpers';

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const total = (b: Record<string, number>) =>
  Object.values(b).reduce((n, v) => n + v, 0);

describe('ledger', () => {
  let app: INestApplication;
  let ledger: LedgerService;
  let prisma: PrismaService;
  let ws1: string;
  let ws2: string;

  beforeAll(async () => {
    await resetDb();
    app = await bootApi();
    ledger = app.get(LedgerService);
    prisma = app.get(PrismaService);
    ws1 = (
      await prisma.workspace.create({
        data: { slug: 'one', name: 'One', isSeeded: false },
      })
    ).id;
    ws2 = (
      await prisma.workspace.create({
        data: { slug: 'two', name: 'Two', isSeeded: false },
      })
    ).id;
  });

  afterAll(() => app.close());

  beforeEach(async () => {
    await prisma.ledgerEntry.deleteMany();
  });

  const capture = (ref: string, ws: string, gross = 8400, sim = false) =>
    prisma.$transaction((tx) =>
      ledger.post(tx, {
        ref,
        isSimulated: sim,
        lines: ledger.captureLines({
          grossCents: gross,
          platformFeeCents: Math.round(gross * 0.04),
          stripeFeeCents: Math.round(gross * 0.015) + 25,
          workspaceId: ws,
          sim,
        }),
      }),
    );

  it('posting the same ref twice leaves one transaction', async () => {
    const a = await capture('ch_1', ws1);
    const b = await capture('ch_1', ws1);
    expect(b).toBe(a);
    expect(await prisma.ledgerEntry.count()).toBe(4);
  });

  it('two concurrent transactions posting one ref both succeed with one txn', async () => {
    const [a, b] = await Promise.all([
      capture('ch_race', ws1),
      capture('ch_race', ws1),
    ]);
    expect(a).toBe(b);
    const rows = await prisma.ledgerEntry.findMany({
      where: { ref: 'ch_race' },
    });
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map((r) => r.txnId)).size).toBe(1);
  });

  it('refuses a re-post of a ref with different accounts and rolls back', async () => {
    const first = await capture('ch_x', ws1, 8400, false);
    await expect(capture('ch_x', ws1, 8400, true)).rejects.toBeInstanceOf(
      LedgerConflict,
    );
    const rows = await prisma.ledgerEntry.findMany({ where: { ref: 'ch_x' } });
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map((r) => r.txnId))).toEqual(new Set([first]));
  });

  it('refuses a re-post of a ref with different amounts', async () => {
    const first = await capture('ch_y', ws1, 8400);
    await expect(capture('ch_y', ws1, 9000)).rejects.toBeInstanceOf(
      LedgerConflict,
    );
    const rows = await prisma.ledgerEntry.findMany({ where: { ref: 'ch_y' } });
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.txnId === first)).toBe(true);
    expect(total(await ledger.balances())).toBe(0);
  });

  it('stub rows are flagged and never touch stripe_balance', async () => {
    await capture('ch_sim', ws1, 5800, true);
    const rows = await prisma.ledgerEntry.findMany();
    expect(rows.every((r) => r.isSimulated)).toBe(true);
    expect(rows.map((r) => r.account)).not.toContain('stripe_balance');
  });

  it('balances reports all five accounts, per workspace or overall', async () => {
    expect(await ledger.balances()).toEqual({
      stripe_balance: 0,
      sim_psp_balance: 0,
      organizer_payable: 0,
      platform_fees: 0,
      stripe_fees: 0,
    });
    await capture('ch_a', ws1, 8400);
    await capture('ch_b', ws2, 5800);
    const one = await ledger.balances(ws1);
    expect(one.organizer_payable).toBe(-(8400 - 336));
    expect(one.platform_fees).toBe(0);
    const all = await ledger.balances();
    expect(all.platform_fees).toBe(-(336 + 232));
    expect(total(all)).toBe(0);
  });

  it('500 random captures: payable per workspace = sum(G - P), total zero', async () => {
    const rnd = mulberry32(42);
    const owed = { [ws1]: 0, [ws2]: 0 };
    for (let i = 0; i < 500; i++) {
      const gross = 100 + Math.floor(rnd() * 100000);
      const ws = rnd() < 0.5 ? ws1 : ws2;
      owed[ws] += gross - Math.round(gross * 0.04);
      await capture(`ch_p${i}`, ws, gross, rnd() < 0.5);
    }
    expect((await ledger.balances(ws1)).organizer_payable).toBe(-owed[ws1]);
    expect((await ledger.balances(ws2)).organizer_payable).toBe(-owed[ws2]);
    expect(total(await ledger.balances())).toBe(0);
  }, 60000);
});
