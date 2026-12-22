import type { Request } from 'express';
import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Inject,
  Post,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import type { Provider } from '@prisma/client';
import Redis from 'ioredis';
import Stripe from 'stripe';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { dropNextKey } from '../recon/recon.controller';
import { REDIS } from '../redis';
import { PayQueues } from './pay-queues';

export const DUPLICATES_KEY = 'webhook:duplicates';

@Controller('stripe')
export class WebhookController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: PayQueues,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // Real Stripe and the stub post to this one inbox; the secret that verifies names the source.
  private verify(raw?: Buffer, sig?: string) {
    const secrets: [Provider, string | undefined][] = [
      ['stripe', process.env.STRIPE_WEBHOOK_SECRET],
      ['stub', process.env.STUB_WEBHOOK_SECRET],
    ];
    for (const [source, secret] of secrets) {
      if (!secret || !raw || !sig) continue;
      try {
        return {
          source,
          event: Stripe.webhooks.constructEvent(raw, sig, secret),
        };
      } catch {
        // Not signed with this secret; try the next one.
      }
    }
    return null;
  }

  // Runs only on a verified event, so a forged one can neither spend nor test the flag.
  // DEL answers 1 to one caller only: of two events racing in, one is dropped, never both.
  private async dropDemo(event: Stripe.Event) {
    const meta = (event.data.object as { metadata?: Record<string, string> })
      .metadata;
    const ws = meta?.workspaceId;
    if (!ws) return false;
    return (await this.redis.del(dropNextKey(ws))) === 1;
  }

  @Post('webhook')
  @HttpCode(200)
  async receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') sig?: string,
  ) {
    const verified = this.verify(req.rawBody, sig);
    if (!verified) throw new BadRequestException('bad signature');
    const { source, event } = verified;
    if (await this.dropDemo(event)) return;
    const objectId = (event.data.object as { id: string }).id;
    // The insert is the dedupe: a redelivered event id inserts nothing.
    const inserted = await this.prisma.$queryRaw<{ id: string }[]>`
      INSERT INTO "StripeEvent" (id, source, type, "objectId", "receivedAt")
      VALUES (${event.id}, ${source}::"Provider", ${event.type}, ${objectId}, ${this.clock.now()})
      ON CONFLICT (id) DO NOTHING
      RETURNING id`;
    if (inserted.length) {
      await this.queues.webhook(event.id);
      return;
    }
    await this.redis.incr(DUPLICATES_KEY);
    // A row still unprocessed may never have been queued (the add failed after the insert
    // committed), so a redelivery queues it again; the jobId collapses it with a pending one.
    const prior = await this.prisma.stripeEvent.findUniqueOrThrow({
      where: { id: event.id },
      select: { processedAt: true },
    });
    if (!prior.processedAt) await this.queues.webhook(event.id);
  }
}
