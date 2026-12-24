import {
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import Redis from 'ioredis';
import { AuditService } from '../audit/audit.service';
import { CLOCK, type Clock } from '../clock';
import { LedgerService } from '../ledger/ledger.service';
import { limit } from '../limits';
import type { OrgCtx } from '../org/roles.decorator';
import { RefundRefused } from '../pay/payment-provider';
import { PaymentProviders } from '../pay/payment-providers.service';
import { PrismaService } from '../prisma.service';
import { REDIS } from '../redis';
import { SeatEvents } from '../seats/seat-events';

const HOUR = 3_600_000;
export const REFUNDS_PER_WS_HOUR = 30;

type Actor = { actor: string; role: string };
export type SendResult = 'done' | 'refused';

@Injectable()
export class RefundsService {
  private readonly log = new Logger(RefundsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: PaymentProviders,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly events: SeatEvents,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async refund(org: OrgCtx, orderId: string) {
    const tenant = this.prisma.forTenant();
    const order = await tenant.order.findFirst({ where: { id: orderId } });
    if (!order) throw new NotFoundException();
    if (order.payment !== 'captured' || !order.chargeId) {
      throw new ConflictException({ code: 'not_captured' });
    }
    const key = `refund:ws:${org.workspaceId}`;
    if (!(await limit(this.redis, key, REFUNDS_PER_WS_HOUR, HOUR))) {
      throw new HttpException({ code: 'refund_limit' }, 429);
    }

    // The payout claims the same row with the mirror condition, so only one of them wins.
    // A failed payout never moved money, so it reopens refunds.
    // refundedAt holds the claim time while sending; the repair job reads it as the age.
    const { count } = await tenant.order.updateMany({
      where: {
        id: orderId,
        refundState: 'none',
        payoutState: { in: ['none', 'failed'] },
      },
      data: { refundState: 'sending', refundedAt: this.clock.now() },
    });
    if (!count) {
      const now = await tenant.order.findFirstOrThrow({
        where: { id: orderId },
      });
      throw new ConflictException({
        code:
          now.refundState !== 'none'
            ? 'already_refunded'
            : 'refunds_closed_payout_sent',
      });
    }

    let result: SendResult;
    try {
      result = await this.send(orderId, {
        actor: org.memberId,
        role: org.role,
      });
    } catch (e) {
      // Network, 5xx or a failed commit: the refund may exist at the provider, so the
      // order stays in sending and the repair job finishes it with the same key.
      this.log.error(`refund of ${orderId}: ${(e as Error).message}`);
      return { orderId, refundState: 'sending' as const };
    }
    if (result === 'refused') {
      throw new HttpException({ code: 'refund_failed' }, 502);
    }
    return { orderId, refundState: 'done' as const };
  }

  // Calls the provider for an order already claimed (sending) and commits the result.
  // Safe to repeat: the provider call is idempotent on its key and the commit only
  // moves a row that is still in sending.
  async send(orderId: string, by: Actor): Promise<SendResult> {
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { hold: { select: { provider: true } } },
    });
    // Finished or refused by the other caller (the API or the repair job) in the meantime.
    if (order.refundState !== 'sending') {
      return order.refundState === 'done' ? 'done' : 'refused';
    }
    let refundId: string;
    try {
      ({ refundId } = await this.providers
        .providerFor(order.hold.provider)
        .refund(order.chargeId!, `refund:order:${orderId}`));
    } catch (e) {
      if (!(e instanceof RefundRefused)) throw e;
      await this.prisma.order.updateMany({
        where: { id: orderId, refundState: 'sending' },
        data: { refundState: 'none', refundedAt: null },
      });
      this.log.warn(`refund of ${orderId} refused: ${e.message}`);
      return 'refused';
    }
    await this.commit(orderId, refundId, by);
    return 'done';
  }

  private commit(orderId: string, refundId: string, by: Actor) {
    const now = this.clock.now();
    return this.events.run(async (tx, mark) => {
      // Order row first, then tickets and seats. A second committer (the API and the
      // repair job both finishing one order) waits here and then moves nothing.
      const moved = await tx.order.updateMany({
        where: { id: orderId, refundState: 'sending' },
        data: { refundState: 'done', refundId, refundedAt: now },
      });
      if (!moved.count) return;
      const order = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { show: { select: { startsAt: true } }, lines: true },
      });
      await this.ledger.post(tx, {
        ref: refundId,
        isSimulated: order.isSimulated,
        lines: this.ledger.refundLines({
          grossCents: order.totalCents,
          platformFeeCents: order.platformFeeCents,
          workspaceId: order.workspaceId,
          sim: order.isSimulated,
        }),
      });
      // The door batch locks tickets in this order too; any other order can deadlock with it.
      await tx.$queryRaw`
        SELECT "id" FROM "Ticket" WHERE "orderId" = ${orderId} ORDER BY "id" FOR UPDATE`;
      // Read after the wait, so a scan stored in the meantime is older than the refund.
      await tx.ticket.updateMany({
        where: { orderId, revokedAt: null },
        data: { revokedAt: this.clock.now() },
      });
      let freed = 0;
      // A seat freed after the start would go back on sale for a show already running.
      if (order.show.startsAt > now) {
        const seatIds = order.lines.map((l) => l.seatId);
        ({ count: freed } = await tx.seat.updateMany({
          where: { id: { in: seatIds }, status: 'sold', holdId: order.holdId },
          data: { status: 'free', holdId: null },
        }));
        if (freed) await mark(order.showId, seatIds);
      }
      await this.audit.write(tx, {
        workspaceId: order.workspaceId,
        actor: by.actor,
        role: by.role,
        action: 'refund',
        entity: 'order',
        entityId: orderId,
        before: { refundState: 'sending' },
        after: { refundState: 'done', refundId, seatsFreed: freed },
      });
    });
  }
}
