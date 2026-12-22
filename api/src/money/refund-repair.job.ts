import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
} from '@nestjs/common';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { KEEP_JOBS, makeQueue, makeWorker, QUEUES } from '../queues';
import { RefundsService } from './refunds.service';

const BATCH = 50;
// Longer than any provider call the API is still waiting on, so the job does not race it.
const STALE_MS = 2 * 60_000;
const REPAIR = { actor: 'refund-repair', role: 'system' };

@Injectable()
export class RefundRepairJob {
  private readonly log = new Logger(RefundRepairJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: RefundsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async tick() {
    const cutoff = new Date(this.clock.now().getTime() - STALE_MS);
    // refundedAt is the claim time while an order is in sending.
    const stuck = await this.prisma.order.findMany({
      where: { refundState: 'sending', refundedAt: { lte: cutoff } },
      select: { id: true },
      orderBy: { refundedAt: 'asc' },
      take: BATCH,
    });
    for (const { id } of stuck) {
      // One order's provider outage must not hold up the rest; the next tick retries it.
      try {
        await this.refunds.send(id, REPAIR);
      } catch (e) {
        this.log.error(`refund repair of ${id}: ${(e as Error).message}`);
      }
    }
  }
}

@Injectable()
export class RefundRepairSchedule implements OnApplicationShutdown {
  private queue?: ReturnType<typeof makeQueue>;
  private worker?: ReturnType<typeof makeWorker>;

  constructor(private readonly job: RefundRepairJob) {}

  async start() {
    this.queue = makeQueue(QUEUES.refundRepair);
    await this.queue.upsertJobScheduler(
      'refund-repair-tick',
      { every: 60_000 },
      { opts: KEEP_JOBS },
    );
    this.worker = makeWorker(QUEUES.refundRepair, () => this.job.tick());
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
