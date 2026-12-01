import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CLOCK, type Clock } from '../clock';
import { FinishService } from '../pay/finish.service';
import { PayQueues } from '../pay/pay-queues';
import { PaymentProviders } from '../pay/payment-providers.service';
import { PrismaService } from '../prisma.service';
import { KEEP_JOBS, makeQueue, makeWorker, QUEUES } from '../queues';
import { HoodBus } from '../seats/hood-bus';
import { SeatEvents } from '../seats/seat-events';

const BATCH = 200;
// Long enough that a capture queued at the sale has had its first tries.
const CAPTURE_STALE_MS = 60_000;

type Hold = Prisma.HoldGetPayload<{
  include: { show: true; fan: { select: { displayName: true } } };
}>;

@Injectable()
export class SweepJob {
  private readonly log = new Logger(SweepJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SeatEvents,
    private readonly hood: HoodBus,
    private readonly providers: PaymentProviders,
    private readonly finishing: FinishService,
    private readonly queues: PayQueues,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async tick() {
    const now = this.clock.now();
    const held = await this.prisma.$queryRaw<{ holdId: string }[]>`
      SELECT DISTINCT "holdId" FROM "Seat"
      WHERE status = 'held' AND "heldUntil" <= ${now} AND "holdId" IS NOT NULL
      LIMIT ${BATCH}`;
    const paying = await this.prisma.$queryRaw<{ holdId: string }[]>`
      SELECT DISTINCT "holdId" FROM "Seat"
      WHERE status = 'paying' AND "payingUntil" <= ${now} AND "holdId" IS NOT NULL
      LIMIT ${BATCH}`;
    for (const { holdId } of held) {
      await this.guarded(holdId, (h) => this.release(h));
    }
    for (const { holdId } of paying) {
      await this.guarded(holdId, (h) => this.settle(h));
    }
    await this.requeueCaptures(now);
  }

  // A sold order waits on its capture job alone. That job is dropped after its last retry,
  // and a crash between the sale's commit and the enqueue never makes one, so without this
  // the fan would hold a ticket whose money is never taken. Same job id, so an order whose
  // capture is still queued is not queued twice.
  private async requeueCaptures(now: Date) {
    const stale = await this.prisma.order.findMany({
      where: {
        payment: 'authorized',
        createdAt: { lte: new Date(now.getTime() - CAPTURE_STALE_MS) },
      },
      select: { id: true },
      take: BATCH,
    });
    for (const { id } of stale) await this.queues.capture(id);
  }

  // One hold at a time, and one hold's failure (a provider outage on its retrieve) must not
  // keep the rest of the batch waiting: its seats stay as they are and the next tick retries.
  private async guarded(holdId: string, step: (hold: Hold) => Promise<void>) {
    try {
      const hold = await this.prisma.hold.findUniqueOrThrow({
        where: { id: holdId },
        include: { show: true, fan: { select: { displayName: true } } },
      });
      await step(hold);
    } catch (e) {
      this.log.error(`hold ${holdId}: ${(e as Error).message}`);
    }
  }

  private async release(hold: Hold) {
    const freed = await this.events.run(async (tx, mark) => {
      // Hold row first, then seats, the order every other writer uses.
      const moved = await tx.hold.updateMany({
        where: { id: hold.id, status: 'held' },
        data: { status: 'released' },
      });
      if (!moved.count) return 0;
      const seats = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "Seat" SET status = 'free', "holdId" = NULL, "heldUntil" = NULL
        WHERE "holdId" = ${hold.id} AND status = 'held'
        RETURNING id`;
      await mark(
        hold.showId,
        seats.map((s) => s.id),
      );
      return seats.length;
    });
    if (!freed) return;
    await this.emit('sweep.freed', hold, { seats: freed });
  }

  private async settle(hold: Hold) {
    if (hold.status !== 'paying') return;
    // A paying seat is never freed on the timer alone. The fan may have been authorized on a
    // slow bank screen after the window ended, and freeing the seat then would sell it twice
    // or charge a fan who gets no ticket. So the provider is asked first; only "not
    // authorized" frees the seat, and a bank screen still open earns one extension.
    const status = hold.paymentIntentId
      ? (
          await this.providers
            .providerFor(hold.provider)
            .retrieve(hold.paymentIntentId)
        ).status
      : 'canceled';
    if (status === 'requires_capture' || status === 'succeeded') {
      const result = await this.finishing.finish(hold.id);
      await this.emit('sweep.finished', hold, { result });
    } else if (
      (status === 'processing' || status === 'requires_action') &&
      !hold.extended
    ) {
      await this.extend(hold);
    } else {
      await this.cancel(hold, status === 'canceled');
    }
  }

  private async extend(hold: Hold) {
    const extended = await this.events.run(async (tx) => {
      const moved = await tx.hold.updateMany({
        where: { id: hold.id, status: 'paying', extended: false },
        data: { extended: true },
      });
      if (!moved.count) return false;
      // From now when the sweep runs late (a worker restart, a backlog): the old window
      // plus the extension can already be over, and the next tick would cancel at once.
      await tx.$executeRaw`
        UPDATE "Seat"
        SET "payingUntil" = GREATEST("payingUntil", ${this.clock.now()})
          + ${hold.show.extendMs} * interval '1 millisecond'
        WHERE "holdId" = ${hold.id} AND status = 'paying'`;
      return true;
    });
    if (extended) {
      await this.emit('sweep.extended', hold, { ms: hold.show.extendMs });
    }
  }

  private async cancel(hold: Hold, alreadyCanceled: boolean) {
    const freed = await this.events.run(async (tx, mark) => {
      // Matching `extended` as read keeps an extension that landed since from being undone;
      // zero rows also means a concurrent finish sold the hold, and then the seats are not ours.
      const moved = await tx.hold.updateMany({
        where: { id: hold.id, status: 'paying', extended: hold.extended },
        data: { status: 'cancelled' },
      });
      if (!moved.count) return null;
      const seats = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "Seat"
        SET status = 'free', "holdId" = NULL, "heldUntil" = NULL, "payingUntil" = NULL
        WHERE "holdId" = ${hold.id} AND status = 'paying'
        RETURNING id`;
      await mark(
        hold.showId,
        seats.map((s) => s.id),
      );
      return seats.length;
    });
    if (freed === null) return;
    // After the commit, so a cancelled intent never outlives a rolled-back free.
    if (!alreadyCanceled) await this.queues.cancel(hold.id);
    await this.emit('sweep.cancelled', hold, { seats: freed });
  }

  private emit(kind: string, hold: Hold, extra: Record<string, unknown>) {
    return this.hood.emit({
      kind,
      show: hold.showId,
      detail: { fan: hold.fan.displayName, ...extra },
    });
  }
}

@Injectable()
export class SweepSchedule implements OnApplicationShutdown {
  private queue?: ReturnType<typeof makeQueue>;
  private worker?: ReturnType<typeof makeWorker>;

  constructor(private readonly job: SweepJob) {}

  async start() {
    this.queue = makeQueue(QUEUES.sweep);
    await this.queue.upsertJobScheduler(
      'sweep-tick',
      { every: 5000 },
      { opts: KEEP_JOBS },
    );
    this.worker = makeWorker(QUEUES.sweep, () => this.job.tick());
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
