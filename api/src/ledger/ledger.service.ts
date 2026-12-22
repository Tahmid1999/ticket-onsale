import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';

export const ACCOUNTS = [
  'stripe_balance',
  'sim_psp_balance',
  'organizer_payable',
  'platform_fees',
  'stripe_fees',
] as const;

export type Account = (typeof ACCOUNTS)[number];

export type Line = {
  account: Account;
  workspaceId: string | null;
  amountCents: number;
};

export class LedgerUnbalanced extends Error {
  constructor(sum: number) {
    super(`ledger lines sum to ${sum}, not 0`);
    this.name = 'LedgerUnbalanced';
  }
}

export class LedgerConflict extends Error {
  constructor(ref: string) {
    super(`ledger ref ${ref} already posted with different lines`);
    this.name = 'LedgerConflict';
  }
}

@Injectable()
export class LedgerService {
  constructor(private readonly prisma: PrismaService) {}

  // Plain INSERT would raise a unique violation on replay, and in Postgres that
  // aborts the caller's whole transaction. ON CONFLICT DO NOTHING lets a racing
  // second transaction wait for the first to commit, insert nothing, and read
  // back the first txnId.
  async post(
    tx: Prisma.TransactionClient,
    input: { ref: string; isSimulated: boolean; lines: Line[] },
  ): Promise<string> {
    const { ref, isSimulated, lines } = input;
    const sum = lines.reduce((n, l) => n + l.amountCents, 0);
    if (sum !== 0) throw new LedgerUnbalanced(sum);
    if (new Set(lines.map((l) => l.account)).size !== lines.length)
      throw new Error('ledger lines repeat an account');

    const txnId = randomUUID();
    const values = lines.map(
      (l) =>
        Prisma.sql`(${randomUUID()}, ${txnId}, ${l.account}, ${l.workspaceId}, ${l.amountCents}, ${ref}, ${isSimulated})`,
    );
    await tx.$executeRaw`
      INSERT INTO "LedgerEntry" ("id", "txnId", "account", "workspaceId", "amountCents", "ref", "isSimulated")
      VALUES ${Prisma.join(values)}
      ON CONFLICT ("ref", "account") DO NOTHING`;

    // A replay must be the same posting. Otherwise ON CONFLICT would have
    // dropped lines silently or split the ref across two txnIds.
    const rows = await tx.ledgerEntry.findMany({ where: { ref } });
    const key = (a: string, w: string | null, n: number, s: boolean) =>
      `${a}|${w}|${n}|${s}`;
    const want = new Set(
      lines.map((l) =>
        key(l.account, l.workspaceId, l.amountCents, isSimulated),
      ),
    );
    const same =
      rows.length === lines.length &&
      new Set(rows.map((r) => r.txnId)).size === 1 &&
      rows.every((r) =>
        want.has(key(r.account, r.workspaceId, r.amountCents, r.isSimulated)),
      );
    if (!same) throw new LedgerConflict(ref);
    return rows[0].txnId;
  }

  captureLines(o: {
    grossCents: number;
    platformFeeCents: number;
    stripeFeeCents: number;
    workspaceId: string;
    sim: boolean;
  }): Line[] {
    return [
      {
        account: o.sim ? 'sim_psp_balance' : 'stripe_balance',
        workspaceId: null,
        amountCents: o.grossCents - o.stripeFeeCents,
      },
      {
        account: 'stripe_fees',
        workspaceId: null,
        amountCents: o.stripeFeeCents,
      },
      {
        account: 'organizer_payable',
        workspaceId: o.workspaceId,
        amountCents: -(o.grossCents - o.platformFeeCents),
      },
      {
        account: 'platform_fees',
        workspaceId: null,
        amountCents: -o.platformFeeCents,
      },
    ];
  }

  refundLines(o: {
    grossCents: number;
    platformFeeCents: number;
    workspaceId: string;
    sim: boolean;
  }): Line[] {
    return [
      {
        account: o.sim ? 'sim_psp_balance' : 'stripe_balance',
        workspaceId: null,
        amountCents: -o.grossCents,
      },
      {
        account: 'organizer_payable',
        workspaceId: o.workspaceId,
        amountCents: o.grossCents - o.platformFeeCents,
      },
      {
        account: 'platform_fees',
        workspaceId: null,
        amountCents: o.platformFeeCents,
      },
    ];
  }

  payoutLines(o: {
    amountCents: number;
    workspaceId: string;
    sim: boolean;
  }): Line[] {
    return [
      {
        account: 'organizer_payable',
        workspaceId: o.workspaceId,
        amountCents: o.amountCents,
      },
      {
        account: o.sim ? 'sim_psp_balance' : 'stripe_balance',
        workspaceId: null,
        amountCents: -o.amountCents,
      },
    ];
  }

  async balances(workspaceId?: string): Promise<Record<Account, number>> {
    const rows = await this.prisma.ledgerEntry.groupBy({
      by: ['account'],
      where: workspaceId ? { workspaceId } : undefined,
      _sum: { amountCents: true },
    });
    const out = Object.fromEntries(ACCOUNTS.map((a) => [a, 0])) as Record<
      Account,
      number
    >;
    for (const r of rows) out[r.account as Account] = r._sum.amountCents ?? 0;
    return out;
  }
}
