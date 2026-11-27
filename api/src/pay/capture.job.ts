import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { FinishService } from './finish.service';
import { CaptureRefused } from './payment-provider';
import { PaymentProviders } from './payment-providers.service';
import { PayQueues } from './pay-queues';

@Injectable()
export class CaptureJob {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: PaymentProviders,
    private readonly finish: FinishService,
    private readonly queues: PayQueues,
  ) {}

  async run(orderId: string): Promise<'captured' | 'capture_failed'> {
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { hold: true },
    });
    if (order.payment === 'captured') return 'captured';
    if (order.payment === 'capture_failed') {
      // A retry after the cancel failed to queue.
      await this.queues.cancel(order.holdId);
      return 'capture_failed';
    }
    const provider = this.providers.providerFor(order.hold.provider);
    const pi = order.hold.paymentIntentId!;
    try {
      const c = await provider.capture(pi, `capture:order:${orderId}`);
      await this.finish.recordCapture(orderId, c.chargeId, c.feeCents);
      return 'captured';
    } catch (e) {
      // Anything but a refusal (network, 5xx) goes back to BullMQ for a retry.
      if (!(e instanceof CaptureRefused)) throw e;
    }
    // A refusal while the provider still holds the authorization is not a lost payment
    // (a glitch, an incident on their side); voiding the sale then would take a paid seat
    // away. Thrown, so it is retried, and the sweeper re-queues it if the retries run out.
    if ((await provider.retrieve(pi)).status === 'requires_capture') {
      throw new Error(`capture of ${pi} refused while still authorized`);
    }
    // Stripe also refuses a capture that already happened, so ask before calling it failed.
    const paid = await provider.captured(pi);
    if (paid) {
      await this.finish.recordCapture(orderId, paid.chargeId, paid.feeCents);
      return 'captured';
    }
    await this.finish.captureFailed(orderId);
    return 'capture_failed';
  }
}
