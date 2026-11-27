import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { FinishService } from './finish.service';
import { PaymentProviders } from './payment-providers.service';
import { PayQueues } from './pay-queues';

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
    private readonly queues: PayQueues,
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
    if (hold.show.mode === 'naive') return 'naive';
    if (FINISH_ON.has(type)) {
      await this.queues.finish(hold.id);
      return 'finish';
    }
    if (type !== 'payment_intent.succeeded') return 'ignored';
    // No order yet means the sale has not been made; finish makes it and queues capture.
    const paid =
      hold.order &&
      (await this.providers.providerFor(hold.provider).captured(objectId));
    if (!hold.order || !paid) {
      await this.queues.finish(hold.id);
      return 'finish';
    }
    const recorded = await this.finish.recordCapture(
      hold.order.id,
      paid.chargeId,
      paid.feeCents,
    );
    return recorded ? 'captured' : 'order_not_capturable';
  }
}
