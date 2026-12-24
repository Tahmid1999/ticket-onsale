import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Show } from '@prisma/client';
import { CLOCK, type Clock } from '../clock';
import { PayoutsService } from '../money/payouts.service';
import { PrismaService } from '../prisma.service';

const PAGE = 50;

type Row = {
  id: string;
  showId: string;
  totalCents: number;
  platformFeeCents: number;
  refundState: string;
  payoutState: string;
  isSimulated: boolean;
  chargeId: string | null;
  refundId: string | null;
  transferId: string | null;
  lines: { vatCents: number }[];
};

const sum = (rows: Row[], pick: (r: Row) => number) =>
  rows.reduce((n, r) => n + pick(r), 0);

// The live sales of one group of orders (real or sim): refunded ones leave gross, VAT and fee.
function totals(rows: Row[]) {
  const live = rows.filter((r) => r.refundState === 'none');
  return {
    live,
    sold: sum(live, (r) => r.lines.length),
    grossCents: sum(live, (r) => r.totalCents),
    vatCents: sum(live, vat),
    platformFeeCents: sum(live, (r) => r.platformFeeCents),
    refundedCents: sum(
      rows.filter((r) => r.refundState !== 'none'),
      (r) => r.totalCents,
    ),
  };
}

const vat = (r: Row) => r.lines.reduce((n, l) => n + l.vatCents, 0);

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payouts: PayoutsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async shows() {
    const now = this.clock.now();
    const rows = await this.prisma.forTenant().show.findMany({
      orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
    });
    const status = (s: Show) => {
      if (s.endedAt) return 'ended';
      if (s.startsAt <= now) return 'started';
      return s.onSaleAt <= now ? 'on_sale' : 'upcoming';
    };
    return {
      shows: rows.map((s) => ({
        id: s.id,
        title: s.title,
        startsAt: s.startsAt,
        status: status(s),
      })),
    };
  }

  private orderRows(showId?: string) {
    return this.prisma.forTenant().order.findMany({
      where: { payment: 'captured', ...(showId ? { showId } : {}) },
      select: {
        id: true,
        showId: true,
        totalCents: true,
        platformFeeCents: true,
        refundState: true,
        payoutState: true,
        isSimulated: true,
        chargeId: true,
        refundId: true,
        transferId: true,
        lines: { select: { vatCents: true } },
      },
    });
  }

  // Ledger rows carry no show, so they are found by the refs of this show's own orders.
  // The refs came from tenant-scoped rows, which is what makes the plain client safe here.
  private async ledgerSum(
    rows: Row[],
    account: 'stripe_fees' | 'organizer_payable',
    refOf: (r: Row) => (string | null)[],
    workspaceId?: string,
  ) {
    const refs = rows.flatMap(refOf).filter((r): r is string => !!r);
    const agg = await this.prisma.ledgerEntry.aggregate({
      where: {
        account,
        ref: { in: refs },
        ...(workspaceId && { workspaceId }),
      },
      _sum: { amountCents: true },
    });
    return agg._sum.amountCents ?? 0;
  }

  async summary(workspaceId: string, showId: string) {
    const tenant = this.prisma.forTenant();
    const show = await tenant.show.findFirst({ where: { id: showId } });
    if (!show) throw new NotFoundException();
    const [seatsLeft, rows, payout] = await Promise.all([
      tenant.seat.count({ where: { showId, status: 'free' } }),
      this.orderRows(showId),
      this.payouts.panel(showId),
    ]);
    const real = rows.filter((r) => !r.isSimulated);
    const sim = rows.filter((r) => r.isSimulated);
    const r = totals(real);
    const s = totals(sim);
    const charge = (x: Row) => [x.chargeId];
    const [stripeFeeCents, simFees, payable] = await Promise.all([
      this.ledgerSum(real, 'stripe_fees', charge),
      this.ledgerSum(sim, 'stripe_fees', charge),
      this.ledgerSum(
        real,
        'organizer_payable',
        (x) => [x.chargeId, x.refundId, x.transferId],
        workspaceId,
      ),
    ]);
    return {
      seatsLeft,
      sold: r.sold,
      grossCents: r.grossCents,
      vatCents: r.vatCents,
      platformFeeCents: r.platformFeeCents,
      stripeFeeCents,
      refundedCents: r.refundedCents,
      // organizer_payable is credited with the organizer's share on capture (negative) and
      // debited on refund and payout, so what is still owed is minus its balance.
      netToOrganizerCents: -payable + payout.sentCents,
      payout,
      sim: {
        orders: sim.length,
        sold: s.sold,
        grossCents: s.grossCents,
        platformFeeCents: s.platformFeeCents,
        stripeFeeCents: simFees,
        refundedCents: s.refundedCents,
      },
    };
  }

  async statement() {
    const tenant = this.prisma.forTenant();
    const [shows, rows] = await Promise.all([
      tenant.show.findMany({
        orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
        select: { id: true, title: true },
      }),
      this.orderRows(),
    ]);
    const real = rows.filter((r) => !r.isSimulated);
    return {
      shows: shows.map((sh) => {
        const mine = real.filter((r) => r.showId === sh.id);
        const t = totals(mine);
        const paid = mine.filter(
          (r) => r.refundState === 'none' && r.payoutState === 'done',
        );
        return {
          showId: sh.id,
          title: sh.title,
          grossCents: t.grossCents,
          vatCents: t.vatCents,
          platformFeeCents: t.platformFeeCents,
          netCents: t.grossCents - t.platformFeeCents,
          paidOutCents: sum(paid, (r) => r.totalCents - r.platformFeeCents),
        };
      }),
    };
  }

  private cursorId(cursor?: string) {
    if (!cursor) return null;
    const id = Buffer.from(cursor, 'base64url').toString();
    if (!id || Buffer.from(id).toString('base64url') !== cursor) {
      throw new BadRequestException('bad cursor');
    }
    return id;
  }

  async orders(showId: string, cursor?: string) {
    const tenant = this.prisma.forTenant();
    const show = await tenant.show.findFirst({ where: { id: showId } });
    if (!show) throw new NotFoundException();
    const from = this.cursorId(cursor);
    if (
      from &&
      !(await tenant.order.findFirst({ where: { id: from, showId } }))
    ) {
      throw new BadRequestException('bad cursor');
    }
    // Keyset on (createdAt, id) in SQL: a JS Date would cut the microseconds off the cursor.
    const after = from
      ? Prisma.sql`AND ("createdAt", "id") < (SELECT "createdAt", "id" FROM "Order" WHERE "id" = ${from})`
      : Prisma.empty;
    const found = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Order" WHERE "showId" = ${showId} AND "workspaceId" = ${show.workspaceId} ${after}
      ORDER BY "createdAt" DESC, "id" DESC LIMIT ${PAGE + 1}`;
    const ids = found.slice(0, PAGE).map((r) => r.id);
    const list = await tenant.order.findMany({
      where: { id: { in: ids } },
      include: { lines: { select: { seatId: true } } },
    });
    const seats = await tenant.seat.findMany({
      where: { id: { in: list.flatMap((o) => o.lines.map((l) => l.seatId)) } },
      select: { id: true, label: true },
    });
    const label = new Map(seats.map((s) => [s.id, s.label]));
    const byId = new Map(list.map((o) => [o.id, o]));
    return {
      orders: ids.map((id) => {
        const o = byId.get(id)!;
        const badges = [
          o.refundState !== 'none'
            ? 'refunded'
            : o.payoutState === 'done'
              ? 'paid out'
              : 'sold',
        ];
        if (o.isSimulated) badges.push('sim');
        return {
          id: o.id,
          createdAt: o.createdAt,
          totalCents: o.totalCents,
          platformFeeCents: o.platformFeeCents,
          seats: o.lines.map((l) => label.get(l.seatId) ?? l.seatId),
          badges,
        };
      }),
      nextCursor:
        found.length > PAGE
          ? Buffer.from(ids[ids.length - 1]).toString('base64url')
          : null,
    };
  }

  async audit(workspaceId: string, cursor?: string) {
    const tenant = this.prisma.forTenant();
    const from = this.cursorId(cursor);
    if (from && !(await tenant.auditLog.findFirst({ where: { id: from } }))) {
      throw new BadRequestException('bad cursor');
    }
    const after = from
      ? Prisma.sql`AND ("at", "id") < (SELECT "at", "id" FROM "AuditLog" WHERE "id" = ${from})`
      : Prisma.empty;
    const found = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "AuditLog" WHERE "workspaceId" = ${workspaceId} ${after}
      ORDER BY "at" DESC, "id" DESC LIMIT ${PAGE + 1}`;
    const ids = found.slice(0, PAGE).map((r) => r.id);
    const list = await tenant.auditLog.findMany({ where: { id: { in: ids } } });
    const byId = new Map(list.map((e) => [e.id, e]));
    return {
      entries: ids.map((id) => byId.get(id)!),
      nextCursor:
        found.length > PAGE
          ? Buffer.from(ids[ids.length - 1]).toString('base64url')
          : null,
    };
  }
}
