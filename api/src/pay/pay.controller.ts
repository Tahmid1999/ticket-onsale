import {
  ConflictException,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import Redis from 'ioredis';
import { CLOCK, type Clock } from '../clock';
import { FanGuard, type FanRequest } from '../fans/fan.guard';
import { HOUR, ipHash } from '../fans/fans.service';
import { limit } from '../limits';
import { PrismaService } from '../prisma.service';
import { REDIS } from '../redis';
import { HoodBus } from '../seats/hood-bus';
import { SeatEvents } from '../seats/seat-events';
import { PaymentProviders } from './payment-providers.service';
import { PayQueues } from './pay-queues';

const STRIPE_CHECKOUTS_PER_IP_HOUR = 10;

@Controller('holds')
@UseGuards(FanGuard)
export class PayController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: PaymentProviders,
    private readonly events: SeatEvents,
    private readonly hood: HoodBus,
    private readonly queues: PayQueues,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async owned(id: string, fanId: string) {
    const hold = await this.prisma.hold.findUnique({
      where: { id },
      include: { show: true, fan: { select: { displayName: true } } },
    });
    if (!hold || hold.fanId !== fanId || hold.show.mode === 'naive') {
      throw new NotFoundException();
    }
    return hold;
  }

  @Post(':id/pay')
  async pay(@Param('id') id: string, @Req() req: FanRequest) {
    const hold = await this.owned(id, req.fanId);
    // A reload of the card page lands here again and must get the same intent back, with
    // its status: an intent already authorized must not get a second card form.
    if (hold.status === 'paying') {
      const intent = await this.providers
        .providerFor(hold.provider)
        .retrieve(hold.paymentIntentId!);
      return {
        clientSecret: intent.clientSecret,
        provider: hold.provider,
        status: intent.status,
      };
    }
    if (hold.status !== 'held') {
      throw new ConflictException({ error: 'not_active' });
    }
    const seats = await this.prisma.seat.findMany({
      where: { holdId: id, status: 'held' },
    });
    if (seats.length !== hold.seatIds.length) {
      throw new ConflictException({ error: 'not_active' });
    }
    const now = this.clock.now();
    const heldUntil = seats[0].heldUntil!;
    if (heldUntil <= now) throw new ConflictException({ error: 'expired' });
    // Counted here, not on reloads or stub holds: it caps how fast one caller can spend
    // Stripe test-mode requests.
    if (
      hold.provider === 'stripe' &&
      !(await limit(
        this.redis,
        `checkout:${ipHash(req.ip ?? '')}`,
        STRIPE_CHECKOUTS_PER_IP_HOUR,
        HOUR,
      ))
    ) {
      throw new HttpException(
        { error: 'too_many_checkouts' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Created before the transaction so no seat lock is held across a provider call. The
    // key makes a retry after a failed transaction get the same intent back.
    const intent = await this.providers
      .providerFor(hold.provider)
      .createIntent({
        amountCents: seats.reduce((n, s) => n + s.priceCents, 0),
        captureMethod: 'manual',
        holdId: id,
        workspaceId: hold.show.workspaceId,
        idempotencyKey: `pi:hold:${id}`,
      });
    const payingUntil = new Date(
      Math.max(heldUntil.getTime(), now.getTime() + hold.show.payingMs),
    );
    await this.events.run(async (tx, mark) => {
      const moved = await tx.hold.updateMany({
        where: { id, status: 'held' },
        data: { status: 'paying', paymentIntentId: intent.id },
      });
      if (!moved.count) throw new ConflictException({ error: 'not_active' });
      await tx.seat.updateMany({
        where: { holdId: id, status: 'held' },
        data: { status: 'paying', payingUntil },
      });
      await mark(hold.showId, hold.seatIds);
    });
    await this.hood.emit({
      kind: 'pay.started',
      show: hold.showId,
      detail: {
        fan: hold.fan.displayName,
        seats: hold.seatIds.length,
        provider: hold.provider,
      },
    });
    return {
      clientSecret: intent.clientSecret,
      provider: hold.provider,
      status: intent.status,
    };
  }

  // The browser is back from 3-D Secure. It says nothing about the outcome; finish asks the
  // provider, so a fan who fakes this call gains nothing.
  @Post(':id/confirmed')
  @HttpCode(202)
  async confirmed(@Param('id') id: string, @Req() req: FanRequest) {
    const hold = await this.owned(id, req.fanId);
    await this.queues.finish(hold.id);
  }
}
