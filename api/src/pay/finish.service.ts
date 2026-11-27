import { Injectable } from '@nestjs/common';
import { Prisma, type Seat } from '@prisma/client';
import { LedgerService } from '../ledger/ledger.service';
import { splitVat } from '../money/vat';
import { PrismaService } from '../prisma.service';
import { HoodBus } from '../seats/hood-bus';
import { SeatEvents } from '../seats/seat-events';
import { TicketsService } from '../tickets/tickets.service';
import type { IntentStatus } from './payment-provider';
import { PaymentProviders } from './payment-providers.service';
import { PayQueues } from './pay-queues';

const VAT_BPS = 700;
const PLATFORM_FEE = 0.04;

export type FinishResult =
  'sold' | 'already_sold' | 'lost' | 'gone' | 'freed' | 'waiting' | 'noop';

type Hold = Prisma.HoldGetPayload<{
  include: { show: true; fan: { select: { displayName: true } } };
}>;

const freePaying = (tx: Prisma.TransactionClient, holdId: string) =>
  tx.$queryRaw<{ id: string }[]>`
    UPDATE "Seat" SET status = 'free', "holdId" = NULL, "heldUntil" = NULL, "payingUntil" = NULL
    WHERE "holdId" = ${holdId} AND status = 'paying'
    RETURNING id`;

@Injectable()
export class FinishService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SeatEvents,
    private readonly hood: HoodBus,
    private readonly providers: PaymentProviders,
    private readonly ledger: LedgerService,
    private readonly tickets: TicketsService,
    private readonly queues: PayQueues,
  ) {}

  // Safe to call any number of times, from any trigger: the webhook, the fan's browser back
  // from 3-D Secure, or the sweeper.
  async finish(holdId: string): Promise<FinishResult> {
    const hold = await this.prisma.hold.findUnique({
      where: { id: holdId },
      include: { show: true, fan: { select: { displayName: true } } },
    });
    // Naive-mode holds belong to the race's unsafe store, which settles its own way.
    if (!hold?.paymentIntentId || hold.show.mode === 'naive') return 'noop';
    const intent = await this.providers
      .providerFor(hold.provider)
      .retrieve(hold.paymentIntentId);
    switch (intent.status) {
      case 'requires_capture':
      case 'succeeded':
        return this.sell(hold);
      case 'canceled':
      case 'requires_payment_method':
        return this.free(hold, intent.status);
      default:
        // The bank has not answered yet; only the sweeper decides when to stop waiting.
        return 'waiting';
    }
  }

  private async sell(hold: Hold): Promise<FinishResult> {
    const out = await this.events.run(async (tx, mark) => {
      // Hold row first, then seats: release and the sweeper lock in the same order.
      const moved = await tx.hold.updateMany({
        where: { id: hold.id, status: 'paying' },
        data: { status: 'sold' },
      });
      if (!moved.count) {
        const now = await tx.hold.findUniqueOrThrow({
          where: { id: hold.id },
          include: { order: true },
        });
        return now.status === 'sold'
          ? ({ kind: 'already_sold', order: now.order } as const)
          : ({ kind: 'gone' } as const);
      }
      const seats = await tx.$queryRaw<Seat[]>`
        SELECT * FROM "Seat" WHERE "holdId" = ${hold.id} ORDER BY id FOR UPDATE`;
      const paying = seats.filter((s) => s.status === 'paying');
      if (!hold.seatIds.every((id) => paying.some((s) => s.id === id))) {
        await tx.hold.update({
          where: { id: hold.id },
          data: { status: 'cancelled' },
        });
        const freed = await freePaying(tx, hold.id);
        if (freed.length) {
          await mark(
            hold.showId,
            freed.map((s) => s.id),
          );
        }
        return { kind: 'lost' } as const;
      }
      await tx.seat.updateMany({
        where: { holdId: hold.id, status: 'paying' },
        data: { status: 'sold', heldUntil: null, payingUntil: null },
      });
      const totalCents = paying.reduce((n, s) => n + s.priceCents, 0);
      const order = await tx.order.create({
        data: {
          workspaceId: hold.show.workspaceId,
          showId: hold.showId,
          fanId: hold.fanId,
          holdId: hold.id,
          totalCents,
          platformFeeCents: Math.round(totalCents * PLATFORM_FEE),
          payment: 'authorized',
          isSimulated: hold.provider === 'stub',
        },
      });
      await tx.orderLine.createMany({
        data: paying.map((s) => ({
          orderId: order.id,
          seatId: s.id,
          grossCents: s.priceCents,
          vatBps: VAT_BPS,
          ...splitVat(s.priceCents, VAT_BPS),
        })),
      });
      await this.tickets.issue(tx, order.id, paying);
      await mark(hold.showId, hold.seatIds);
      return { kind: 'sold', order } as const;
    });

    // Capture only after the commit. Had the sale rolled back with the money already taken,
    // the fan would be charged for a seat they did not get; an uncaptured authorization
    // costs nothing and is cancelled or lapses.
    const detail = { fan: hold.fan.displayName, seats: hold.seatIds.length };
    switch (out.kind) {
      case 'sold':
        await this.queues.capture(out.order.id);
        await this.hood.emit({
          kind: 'finish.sold',
          show: hold.showId,
          detail: { ...detail, cents: out.order.totalCents },
        });
        return 'sold';
      case 'already_sold':
        // A capture that ran out of retries left the order authorized; this re-queues it.
        if (out.order?.payment === 'authorized') {
          await this.queues.capture(out.order.id);
        }
        return 'already_sold';
      case 'lost':
        await this.queues.cancel(hold.id);
        await this.hood.emit({
          kind: 'finish.lost',
          show: hold.showId,
          detail,
        });
        return 'lost';
      case 'gone':
        await this.queues.cancel(hold.id);
        return 'gone';
    }
  }

  private async free(hold: Hold, status: IntentStatus): Promise<FinishResult> {
    const freed = await this.events.run(async (tx, mark) => {
      const moved = await tx.hold.updateMany({
        where: { id: hold.id, status: 'paying' },
        data: { status: 'cancelled' },
      });
      if (!moved.count) return false;
      const seats = await freePaying(tx, hold.id);
      await mark(
        hold.showId,
        seats.map((s) => s.id),
      );
      return true;
    });
    if (!freed) return 'noop';
    // requires_payment_method can still be confirmed later; cancelling stops a card being
    // authorized for seats that are no longer held.
    if (status !== 'canceled') await this.queues.cancel(hold.id);
    await this.hood.emit({
      kind: 'finish.freed',
      show: hold.showId,
      detail: {
        fan: hold.fan.displayName,
        seats: hold.seatIds.length,
        intent: status,
      },
    });
    return 'freed';
  }

  // Called from the capture response and the succeeded webhook, whichever lands first.
  async recordCapture(orderId: string, chargeId: string, feeCents: number) {
    const order = await this.prisma.$transaction(async (tx) => {
      // 'captured' stays in the WHERE so the second of two racing callers goes on to the
      // ledger post, which the unique ref turns into a no-op, rather than failing.
      const moved = await tx.order.updateMany({
        where: { id: orderId, payment: { in: ['authorized', 'captured'] } },
        data: { payment: 'captured', chargeId },
      });
      if (!moved.count) return null;
      const o = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { fan: { select: { displayName: true } } },
      });
      await this.ledger.post(tx, {
        ref: chargeId,
        isSimulated: o.isSimulated,
        lines: this.ledger.captureLines({
          grossCents: o.totalCents,
          platformFeeCents: o.platformFeeCents,
          stripeFeeCents: feeCents,
          workspaceId: o.workspaceId,
          sim: o.isSimulated,
        }),
      });
      return o;
    });
    if (!order) return false;
    await this.hood.emit({
      kind: 'capture.ok',
      show: order.showId,
      detail: {
        fan: order.fan.displayName,
        cents: order.totalCents,
        sim: order.isSimulated,
      },
    });
    return true;
  }

  async captureFailed(orderId: string) {
    const order = await this.events.run(async (tx, mark) => {
      // Order row first here: nothing locks a hold and then its existing order, so this
      // cannot deadlock with finish; hold still goes before seats.
      const moved = await tx.order.updateMany({
        where: { id: orderId, payment: 'authorized' },
        data: { payment: 'capture_failed' },
      });
      if (!moved.count) return null;
      const o = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { fan: { select: { displayName: true } } },
      });
      await tx.hold.update({
        where: { id: o.holdId },
        data: { status: 'cancelled' },
      });
      await tx.ticket.deleteMany({ where: { orderId } });
      // sold -> free is the one move outside the seat state rules. It is allowed only here,
      // where the money was never taken, so the seat can be sold again.
      const freed = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "Seat" SET status = 'free', "holdId" = NULL, "heldUntil" = NULL, "payingUntil" = NULL
        WHERE "holdId" = ${o.holdId} AND status = 'sold'
        RETURNING id`;
      await mark(
        o.showId,
        freed.map((s) => s.id),
      );
      return o;
    });
    if (!order) return false;
    await this.queues.cancel(order.holdId);
    await this.hood.emit({
      kind: 'capture.failed',
      show: order.showId,
      detail: { fan: order.fan.displayName, cents: order.totalCents },
    });
    return true;
  }

  async cancelIntent(holdId: string) {
    const hold = await this.prisma.hold.findUniqueOrThrow({
      where: { id: holdId },
    });
    if (!hold.paymentIntentId) return;
    await this.providers
      .providerFor(hold.provider)
      .cancel(hold.paymentIntentId, `cancel:hold:${holdId}`);
  }
}
