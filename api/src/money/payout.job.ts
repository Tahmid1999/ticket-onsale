import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
} from '@nestjs/common';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { KEEP_JOBS, makeQueue, makeWorker, QUEUES } from '../queues';
import { PayoutsService } from './payouts.service';

const BATCH = 200;
// Longer than any transfer call a tick is still waiting on, so a retry does not race it.
const STALE_MS = 2 * 60_000;

@Injectable()
export class PayoutJob {
  private readonly log = new Logger(PayoutJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly payouts: PayoutsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async tick() {
    const now = this.clock.now();
    const cutoff = new Date(now.getTime() - STALE_MS);
    // paidOutAt is the claim time while an order is in sending.
    const stale = await this.prisma.order.findMany({
      where: { payoutState: 'sending', paidOutAt: { lte: cutoff } },
      select: { id: true },
      orderBy: { paidOutAt: 'asc' },
      take: BATCH,
    });
    const due = await this.prisma.order.findMany({
      where: {
        payment: 'captured',
        refundState: 'none',
        payoutState: 'none',
        show: { payoutAt: { lte: now } },
        // Real money needs an account that can take it; sim orders never leave the stub.
        OR: [{ isSimulated: true }, { workspace: { accountStatus: 'active' } }],
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    for (const { id } of stale)
      await this.attempt(id, () => this.payouts.send(id, { retry: true }));
    for (const { id } of due)
      await this.attempt(id, () => this.payouts.pay(id));
  }

  // One order's provider outage must not hold up the rest. A claimed order stays in
  // sending and is retried with the same key once it is stale, until a refusal cap
  // moves it to failed.
  private async attempt(id: string, fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e) {
      this.log.error(`payout of ${id}: ${(e as Error).message}`);
    }
  }
}

@Injectable()
export class PayoutSchedule implements OnApplicationShutdown {
  private queue?: ReturnType<typeof makeQueue>;
  private worker?: ReturnType<typeof makeWorker>;

  constructor(private readonly job: PayoutJob) {}

  async start() {
    this.queue = makeQueue(QUEUES.payout);
    await this.queue.upsertJobScheduler(
      'payout-tick',
      { every: 30_000 },
      { opts: KEEP_JOBS },
    );
    this.worker = makeWorker(QUEUES.payout, () => this.job.tick());
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
