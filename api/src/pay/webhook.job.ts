import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { NaiveService } from '../race/naive.service';
import { FinishService } from './finish.service';
import { PaymentProviders } from './payment-providers.service';

const FINISH_ON = new Set([
  'payment_intent.amount_capturable_updated',
  'payment_intent.canceled',
  'payment_intent.payment_failed',
]);

@Injectable()
export class WebhookJob {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: PaymentProviders,
    private readonly finish: FinishService,
    private readonly naive: NaiveService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // Only the type and the object id are read from the event. Providers send events twice
  // and out of order, so the body may describe a state the intent has already left; finish()
  // and captured() read the intent from the provider instead.
  async run(eventId: string) {
    const ev = await this.prisma.stripeEvent.findUnique({
      where: { id: eventId },
    });
    if (!ev || ev.processedAt) return;
    const result = await this.apply(ev.type, ev.objectId);
    await this.prisma.stripeEvent.update({
      where: { id: eventId },
      data: { processedAt: this.clock.now(), result },
    });
  }

  private async apply(type: string, objectId: string) {
    const hold = await this.prisma.hold.findUnique({
      where: { paymentIntentId: objectId },
      include: { show: { select: { mode: true } }, order: true },
    });
    if (!hold) return 'unknown_intent';
    // The naive store settles its own way: the charge is automatic, so success is final.
    if (hold.show.mode === 'naive') {
      return type === 'payment_intent.succeeded'
        ? `naive_${await this.naive.onSucceeded(hold.id)}`
        : 'naive';
    }
    // finish runs inline, not queued: BullMQ drops an add whose jobId is already active, so
    // a queued finish could be swallowed by one still running from an earlier trigger, while
    // this event got marked processed. finish is idempotent and this job is deduped by event id.
    if (FINISH_ON.has(type))
      return `finish_${await this.finish.finish(hold.id)}`;
    if (type !== 'payment_intent.succeeded') return 'ignored';
    // No order yet means the sale has not been made; finish makes it and queues capture.
    const paid =
      hold.order &&
      (await this.providers.providerFor(hold.provider).captured(objectId));
    if (!hold.order || !paid)
      return `finish_${await this.finish.finish(hold.id)}`;
    const recorded = await this.finish.recordCapture(
      hold.order.id,
      paid.chargeId,
      paid.feeCents,
    );
    return recorded ? 'captured' : 'order_not_capturable';
  }
}
