import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import Stripe from 'stripe';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { KEEP_JOBS, makeQueue, makeWorker, QUEUES } from '../queues';
import { stubEvent } from './stub.provider';

// A real provider sends its events side by side. One after the other, each would wait for the
// API's answer to the one before, and a busy API would look like a slow bank.
const POSTS_AT_ONCE = 10;

@Injectable()
export class StubTickerJob {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async tick() {
    await this.flipDue();
    await this.postPending();
  }

  private async flipDue() {
    const now = this.clock.now();
    const due = await this.prisma.stubIntent.findMany({
      where: { status: 'processing', authorizeAt: { lte: now } },
    });
    for (const row of due) {
      const abandon = row.outcome === 'abandon';
      const status = abandon
        ? 'canceled'
        : row.captureMethod === 'manual'
          ? 'requires_capture'
          : 'succeeded';
      const chargeId =
        status === 'succeeded' ? `ch_stub_${row.id.slice(8)}` : null;
      const type = abandon
        ? 'payment_intent.canceled'
        : status === 'succeeded'
          ? 'payment_intent.succeeded'
          : 'payment_intent.amount_capturable_updated';
      // The status guard lets two workers share the table without flipping a row twice.
      await this.prisma.stubIntent.updateMany({
        where: { id: row.id, status: 'processing' },
        data: {
          status,
          chargeId,
          pendingEvent: stubEvent({ ...row, status, chargeId }, type, now),
        },
      });
    }
  }

  private async postPending() {
    // Claiming clears the column in the same statement, so overlapping ticks post each event once.
    const claimed = await this.prisma.$queryRaw<
      { id: string; pendingEvent: string }[]
    >`WITH due AS (
        SELECT id, "pendingEvent" FROM "StubIntent"
        WHERE "pendingEvent" IS NOT NULL FOR UPDATE SKIP LOCKED)
      UPDATE "StubIntent" t SET "pendingEvent" = NULL FROM due
      WHERE t.id = due.id RETURNING t.id, due."pendingEvent"`;
    const left = claimed.values();
    const postNext = async () => {
      for (const { id, pendingEvent } of left) {
        if (await this.post(pendingEvent)) continue;
        // Only restore if nothing newer was queued meanwhile.
        await this.prisma.stubIntent.updateMany({
          where: { id, pendingEvent: null },
          data: { pendingEvent },
        });
      }
    };
    await Promise.all(Array.from({ length: POSTS_AT_ONCE }, postNext));
  }

  private async post(payload: string) {
    const url =
      process.env.WEBHOOK_URL ||
      `http://localhost:${process.env.PORT || 4130}/stripe/webhook`;
    const signature = Stripe.webhooks.generateTestHeaderString({
      payload,
      secret: process.env.STUB_WEBHOOK_SECRET!,
    });
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'stripe-signature': signature,
        },
        body: payload,
      });
      return res.ok;
    } catch {
      return false;
    }
  }
}

@Injectable()
export class StubTickerSchedule implements OnApplicationShutdown {
  private queue?: ReturnType<typeof makeQueue>;
  private worker?: ReturnType<typeof makeWorker>;

  constructor(private readonly job: StubTickerJob) {}

  async start() {
    this.queue = makeQueue(QUEUES.stub);
    await this.queue.upsertJobScheduler(
      'stub-tick',
      { every: 250 },
      { opts: KEEP_JOBS },
    );
    this.worker = makeWorker(QUEUES.stub, () => this.job.tick());
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
