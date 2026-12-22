import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { CLOCK, type Clock } from '../clock';
import { LedgerService } from '../ledger/ledger.service';
import { TransferRefused } from '../pay/payment-provider';
import { PaymentProviders } from '../pay/payment-providers.service';
import { PrismaService } from '../prisma.service';
import { TX_OPTIONS } from '../tx-options';

export type PayResult = 'done' | 'skipped';

// About 10 min of job retries. Only definite refusals count: after a network error the
// transfer may exist, so that order stays in sending until a retry finds it.
const MAX_TRANSFER_REFUSALS = 5;

@Injectable()
export class PayoutsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: PaymentProviders,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // Claims the order and sends its transfer. 'skipped' when a refund got it first.
  async pay(orderId: string): Promise<PayResult> {
    // The refund claims the same row with the mirror condition, so only one of them wins.
    // paidOutAt holds the claim time while sending; the job reads it as the age.
    const { count } = await this.prisma.order.updateMany({
      where: {
        id: orderId,
        payment: 'captured',
        chargeId: { not: null },
        refundState: 'none',
        payoutState: 'none',
      },
      data: { payoutState: 'sending', paidOutAt: this.clock.now() },
    });
    if (!count) return 'skipped';
    return this.send(orderId);
  }

  // Sends the transfer for an order already claimed (sending) and commits it. Safe to
  // repeat: the transfer is idempotent on its key and the commit only moves a row that
  // is still in sending. The key lasts 24 h, so a retry first looks for a transfer
  // that went through but was never committed.
  async send(
    orderId: string,
    opts: { retry?: boolean } = {},
  ): Promise<PayResult> {
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        hold: { select: { provider: true } },
        workspace: { select: { stripeAccountId: true } },
      },
    });
    if (order.payoutState !== 'sending') {
      return order.payoutState === 'done' ? 'done' : 'skipped';
    }
    const sim = order.hold.provider === 'stub';
    const provider = this.providers.providerFor(order.hold.provider);
    const where = {
      chargeId: order.chargeId!,
      destination: sim ? null : order.workspace.stripeAccountId,
      transferGroup: `show:${order.showId}`,
    };
    const found = opts.retry ? await provider.findTransfer(where) : null;
    let transferId = found?.transferId;
    if (!transferId) {
      try {
        ({ transferId } = await provider.transfer({
          ...where,
          amountCents: order.totalCents - order.platformFeeCents,
          idempotencyKey: `transfer:order:${orderId}`,
        }));
      } catch (e) {
        if (e instanceof TransferRefused) await this.refused(orderId, e);
        throw e;
      }
    }
    await this.commit(orderId, transferId);
    return 'done';
  }

  // Counts a refusal; at the cap the order leaves sending for failed, which stops the
  // retries and lets the organizer refund it. No money moved, so no ledger rows.
  private refused(orderId: string, e: TransferRefused) {
    return this.prisma.$transaction(async (tx) => {
      const moved = await tx.order.updateMany({
        where: { id: orderId, payoutState: 'sending' },
        data: { payoutRefusals: { increment: 1 } },
      });
      if (!moved.count) return;
      const order = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
      });
      if (order.payoutRefusals < MAX_TRANSFER_REFUSALS) return;
      await tx.order.update({
        where: { id: orderId },
        data: { payoutState: 'failed', paidOutAt: null },
      });
      await this.audit.write(tx, {
        workspaceId: order.workspaceId,
        actor: 'system',
        role: 'system',
        action: 'payout_failed',
        entity: 'order',
        entityId: orderId,
        before: { payoutState: 'sending' },
        after: { payoutState: 'failed', reason: e.message },
      });
    }, TX_OPTIONS);
  }

  private commit(orderId: string, transferId: string) {
    const now = this.clock.now();
    return this.prisma.$transaction(async (tx) => {
      // A second committer (the job's retry racing a slow first send) moves nothing.
      const moved = await tx.order.updateMany({
        where: { id: orderId, payoutState: 'sending' },
        data: { payoutState: 'done', transferId, paidOutAt: now },
      });
      if (!moved.count) return;
      const order = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
      });
      const amountCents = order.totalCents - order.platformFeeCents;
      await this.ledger.post(tx, {
        ref: transferId,
        isSimulated: order.isSimulated,
        lines: this.ledger.payoutLines({
          amountCents,
          workspaceId: order.workspaceId,
          sim: order.isSimulated,
        }),
      });
      await this.audit.write(tx, {
        workspaceId: order.workspaceId,
        actor: 'system',
        role: 'system',
        action: 'payout',
        entity: 'order',
        entityId: orderId,
        before: { payoutState: 'sending' },
        after: { payoutState: 'done', transferId, amountCents },
      });
    }, TX_OPTIONS);
  }

  async panel(showId: string) {
    const tenant = this.prisma.forTenant();
    const show = await tenant.show.findFirst({
      where: { id: showId },
      select: { payoutAt: true, workspaceId: true },
    });
    if (!show) throw new NotFoundException();
    const ws = await tenant.workspace.findFirstOrThrow({
      where: { id: show.workspaceId },
      select: { accountStatus: true },
    });
    const captured = { showId, payment: 'captured' as const };
    const [pending, sent, refunded, sum] = await Promise.all([
      tenant.order.count({
        where: {
          ...captured,
          refundState: 'none',
          payoutState: { not: 'done' },
        },
      }),
      tenant.order.count({ where: { ...captured, payoutState: 'done' } }),
      tenant.order.count({
        where: { ...captured, refundState: { not: 'none' } },
      }),
      tenant.order.aggregate({
        // Bot orders move no money, so they never count as sent.
        where: { ...captured, payoutState: 'done', isSimulated: false },
        _sum: { totalCents: true, platformFeeCents: true },
      }),
    ]);
    return {
      payoutAt: show.payoutAt,
      accountStatus: ws.accountStatus,
      orders: { pending, sent, refunded },
      sentCents: (sum._sum.totalCents ?? 0) - (sum._sum.platformFeeCents ?? 0),
    };
  }
}
