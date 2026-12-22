import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import type { ReconRun } from '@prisma/client';
import { CLOCK, type Clock } from '../clock';
import { reconSince } from '../env';
import { FinishService } from '../pay/finish.service';
import { PrismaService } from '../prisma.service';
import { StripeLister, type Bt, type Pi } from './stripe-lister';

export type { Bt, Pi };

const DAY = 86_400_000;
// The balance transaction is made at capture, the ledger line a moment later: Stripe objects
// this far before the window still count as seen, so a line just inside is not called missing.
const SLACK_MS = 3_600_000;
// Types that move a sale's money. Anything else (Stripe's own fees, Connect fees,
// adjustments) has no ledger line of ours and is only totalled.
const COUNTED = new Set(['charge', 'refund', 'transfer', 'payment_refund']);
const HEALABLE = new Set(['requires_capture', 'succeeded']);

export type ItemKind =
  | 'missing_in_ledger'
  | 'missing_in_stripe'
  | 'mismatch'
  | 'healed'
  | 'unhealed';

export type Item = {
  kind: ItemKind;
  ref: string;
  type: string | null;
  stripeCents: number | null;
  ledgerCents: number | null;
};

export type ReconItem = Item & { workspaceId: string | null; result?: string };

export type ReconItems = {
  trigger: 'nightly' | 'button';
  otherCents: number;
  list: ReconItem[];
};

type LedgerRow = { ref: string; amountCents: number; createdAt: Date };

export function reconWindow(floor: Date, lastOkStartedAt: Date | null) {
  if (!lastOkStartedAt) return floor;
  return new Date(Math.max(floor.getTime(), lastOkStartedAt.getTime() - DAY));
}

// Ledger stripe_balance lines carry Stripe's sign already: a capture is gross minus the
// Stripe fee, a refund minus gross, a transfer minus its amount. So each compares to bt.net.
export function reconcile(a: { since: Date; bts: Bt[]; ledger: LedgerRow[] }) {
  const from = a.since.getTime();
  const net = new Map<string, { type: string; cents: number }>();
  const seen = new Set<string>();
  let otherCents = 0;
  for (const bt of a.bts) {
    const at = bt.created * 1000;
    if (at < from - SLACK_MS) continue;
    const counted = COUNTED.has(bt.type) && !!bt.source;
    if (counted) seen.add(bt.source!);
    if (at < from) continue;
    if (!counted) {
      otherCents += bt.net;
      continue;
    }
    const prior = net.get(bt.source!);
    net.set(bt.source!, {
      type: bt.type,
      cents: (prior?.cents ?? 0) + bt.net,
    });
  }

  const byRef = new Map(a.ledger.map((r) => [r.ref, r]));
  const items: Item[] = [];
  let matched = 0;
  for (const [ref, s] of net) {
    const line = byRef.get(ref);
    const item = { ref, type: s.type, stripeCents: s.cents };
    if (!line)
      items.push({ kind: 'missing_in_ledger', ...item, ledgerCents: null });
    else if (line.amountCents !== s.cents)
      items.push({ kind: 'mismatch', ...item, ledgerCents: line.amountCents });
    else matched++;
  }
  for (const r of a.ledger) {
    if (r.createdAt.getTime() < from || seen.has(r.ref)) continue;
    items.push({
      kind: 'missing_in_stripe',
      ref: r.ref,
      type: null,
      stripeCents: null,
      ledgerCents: r.amountCents,
    });
  }
  const count = (k: ItemKind) => items.filter((i) => i.kind === k).length;
  return {
    matched,
    missingInLedger: count('missing_in_ledger'),
    missingInStripe: count('missing_in_stripe'),
    mismatched: count('mismatch'),
    otherCents,
    items,
  };
}

@Injectable()
export class ReconService {
  private readonly log = new Logger(ReconService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly finish: FinishService,
    private readonly stripe: StripeLister,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // The seed passes its own floor when RECON_SINCE is unset; the job and the button never do.
  async run(
    trigger: 'nightly' | 'button',
    floor = reconSince(),
  ): Promise<ReconRun> {
    if (!floor) throw new ConflictException({ code: 'recon_since_unset' });
    const startedAt = this.clock.now();
    const lastOk = await this.prisma.reconRun.findFirst({
      where: { ok: true },
      orderBy: { startedAt: 'desc' },
      select: { startedAt: true },
    });
    const since = reconWindow(floor, lastOk?.startedAt ?? null);

    const bts: Bt[] = [];
    const listFrom = new Date(since.getTime() - SLACK_MS);
    for await (const bt of this.stripe.balanceTransactions(listFrom))
      bts.push(bt);
    const sources = bts.flatMap((b) => (b.source ? [b.source] : []));
    // Sim lines live on sim_psp_balance and are flagged; both filters keep them out.
    const ledger = await this.prisma.ledgerEntry.findMany({
      where: {
        account: 'stripe_balance',
        isSimulated: false,
        OR: [{ createdAt: { gte: since } }, { ref: { in: sources } }],
      },
      select: { ref: true, amountCents: true, createdAt: true },
    });
    const out = reconcile({ since, bts, ledger });

    const heals = await this.heal(since);
    const healed = heals.filter((h) => h.kind === 'healed').length;
    const unhealed = heals.length - healed;

    const owners = await this.workspacesOf(out.items.map((i) => i.ref));
    const list: ReconItem[] = [
      ...out.items.map((i) => ({
        ...i,
        workspaceId: owners.get(i.ref) ?? null,
      })),
      ...heals,
    ];
    const items: ReconItems = { trigger, otherCents: out.otherCents, list };
    const run = await this.prisma.reconRun.create({
      data: {
        startedAt,
        finishedAt: this.clock.now(),
        since,
        matched: out.matched,
        missingInLedger: out.missingInLedger,
        missingInStripe: out.missingInStripe,
        mismatched: out.mismatched,
        healed,
        items,
        ok:
          out.mismatched === 0 &&
          out.missingInLedger === 0 &&
          out.missingInStripe === 0 &&
          unhealed === 0,
      },
    });
    this.log.log(
      `recon ${trigger}: matched ${run.matched}, missing ledger ${run.missingInLedger}, ` +
        `missing stripe ${run.missingInStripe}, mismatched ${run.mismatched}, healed ${healed}`,
    );
    return run;
  }

  // An authorized or paid intent whose hold has no order is a sale whose webhook never
  // arrived. finish() reads the intent from Stripe and is safe to run again, so a run
  // racing the sweeper or a late webhook still makes one order.
  private async heal(since: Date): Promise<ReconItem[]> {
    const due: Pi[] = [];
    for await (const pi of this.stripe.paymentIntents(since)) {
      if (
        pi.created * 1000 >= since.getTime() &&
        HEALABLE.has(pi.status) &&
        pi.metadata.holdId
      )
        due.push(pi);
    }
    if (!due.length) return [];
    // Holds this database never made (another deploy on the same sandbox) are not ours.
    const holds = await this.prisma.hold.findMany({
      where: {
        id: { in: due.map((p) => p.metadata.holdId) },
        provider: 'stripe',
        order: { is: null },
      },
      select: {
        id: true,
        paymentIntentId: true,
        show: { select: { workspaceId: true } },
      },
    });
    const out: ReconItem[] = [];
    for (const pi of due) {
      const hold = holds.find(
        (h) => h.id === pi.metadata.holdId && h.paymentIntentId === pi.id,
      );
      if (!hold) continue;
      let result: string;
      try {
        result = await this.finish.finish(hold.id);
      } catch (e) {
        result = 'error';
        this.log.error(`recon finish of ${hold.id}: ${(e as Error).message}`);
      }
      // already_sold: a webhook or the sweeper got there first, so nothing was missing.
      if (result === 'already_sold') continue;
      out.push({
        kind: result === 'sold' ? 'healed' : 'unhealed',
        ref: pi.id,
        type: 'payment_intent',
        stripeCents: null,
        ledgerCents: null,
        workspaceId: hold.show.workspaceId,
        result,
      });
    }
    return out;
  }

  // stripe_balance lines carry no workspace; the organizer line of the same posting does.
  // A Stripe object with no posting at all is found through its order.
  private async workspacesOf(refs: string[]) {
    const out = new Map<string, string>();
    if (!refs.length) return out;
    const lines = await this.prisma.ledgerEntry.findMany({
      where: { ref: { in: refs }, account: 'organizer_payable' },
      select: { ref: true, workspaceId: true },
    });
    for (const l of lines) if (l.workspaceId) out.set(l.ref, l.workspaceId);
    const rest = refs.filter((r) => !out.has(r));
    if (!rest.length) return out;
    const orders = await this.prisma.order.findMany({
      where: {
        OR: [
          { chargeId: { in: rest } },
          { refundId: { in: rest } },
          { transferId: { in: rest } },
        ],
      },
      select: {
        workspaceId: true,
        chargeId: true,
        refundId: true,
        transferId: true,
      },
    });
    for (const o of orders)
      for (const r of [o.chargeId, o.refundId, o.transferId])
        if (r && rest.includes(r)) out.set(r, o.workspaceId);
    return out;
  }

  async latest(workspaceId: string) {
    const run = await this.prisma.reconRun.findFirst({
      orderBy: { startedAt: 'desc' },
    });
    if (!run) return { run: null };
    const items = run.items as unknown as ReconItems;
    return {
      run: {
        id: run.id,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        since: run.since,
        ok: run.ok,
        matched: run.matched,
        missingInLedger: run.missingInLedger,
        missingInStripe: run.missingInStripe,
        mismatched: run.mismatched,
        healed: run.healed,
        otherCents: items.otherCents,
        items: items.list.filter((i) => i.workspaceId === workspaceId),
      },
    };
  }
}
