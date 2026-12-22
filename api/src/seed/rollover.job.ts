import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { KEEP_JOBS, makeQueue, makeWorker, QUEUES } from '../queues';
import { ShowsService } from '../shows/shows.service';
import { DemoSales, WEEK_MS } from './demo-sales';
import { ACTS } from './names';

// Monday 03:00 UTC, so the new show is on sale before the Berlin morning.
export const ROLLOVER_REPEAT = { pattern: '0 3 * * 1', tz: 'UTC' };

@Injectable()
export class RolloverJob {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shows: ShowsService,
    private readonly sales: DemoSales,
  ) {}

  async run(now: Date) {
    const ws = await this.prisma.workspace.findFirstOrThrow({
      where: { isSeeded: true },
      include: { venues: true },
    });
    await this.prisma.show.updateMany({
      where: { workspaceId: ws.id, endedAt: null },
      data: { endedAt: now },
    });
    // Ended seeded shows pay out like a visitor's, three hours after the start, so the demo's
    // money panel fills in every week.
    await this.prisma.$executeRaw`
      UPDATE "Show" SET "payoutAt" = "startsAt" + interval '3 hours'
      WHERE "workspaceId" = ${ws.id} AND "endedAt" IS NOT NULL AND "payoutAt" IS NULL`;
    const made = await this.prisma.show.count({
      where: { workspaceId: ws.id },
    });
    const next = await this.shows.createShow({
      workspaceId: ws.id,
      venueId: ws.venues[0].id,
      title: ACTS[made % ACTS.length],
      startsAt: new Date(now.getTime() + WEEK_MS),
      onSaleAt: now,
      mode: 'real',
      kind: 'onsale',
    });
    await this.sales.sell(next.id);
    return next.id;
  }
}

@Injectable()
export class RolloverSchedule implements OnApplicationShutdown {
  private queue?: ReturnType<typeof makeQueue>;
  private worker?: ReturnType<typeof makeWorker>;

  constructor(
    private readonly job: RolloverJob,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // The same worker also takes the one-off jobs `POST /ops/rollover` adds.
  async start() {
    this.queue = makeQueue(QUEUES.rollover);
    await this.queue.upsertJobScheduler('weekly-rollover', ROLLOVER_REPEAT, {
      opts: KEEP_JOBS,
    });
    this.worker = makeWorker(QUEUES.rollover, () =>
      this.job.run(this.clock.now()),
    );
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
