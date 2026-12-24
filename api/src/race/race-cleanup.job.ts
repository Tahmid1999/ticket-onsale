import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { CLOCK, type Clock } from '../clock';
import { diffVersionKey } from '../live/diff.job';
import { PrismaService } from '../prisma.service';
import { admittedKey, qhbKey, qKey } from '../queue/keys';
import { KEEP_JOBS, makeQueue, makeWorker, QUEUES } from '../queues';
import { REDIS } from '../redis';
import { diffAtKey, diffKey } from '../seats/seat-events';
import { botsKey, CURRENT_KEY, VIEW_KEY } from './race.service';

const DAY = 86_400_000;
const KEEP_MS = 7 * DAY;

// Every race leaves 1,000 seats, thousands of holds and bot fans and a ledger txn per
// charge. Old races are dropped whole, ledger txns included: a txn removed in full still
// leaves every remaining txn summing to zero, which a partial delete would not.
@Injectable()
export class RaceCleanupJob {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async run(now: Date) {
    const shows = await this.prisma.show.findMany({
      where: {
        kind: 'race',
        startsAt: { lt: new Date(now.getTime() - KEEP_MS) },
      },
      select: { id: true },
    });
    const ids = shows.map((s) => s.id);
    if (!ids.length) return 0;

    await this.prisma.$transaction(
      async (tx) => {
        const intents = await tx.stubIntent.findMany({
          where: { showId: { in: ids } },
          select: { id: true, chargeId: true },
        });
        const orders = await tx.order.findMany({
          where: { showId: { in: ids } },
          select: { chargeId: true },
        });
        const charges = [...intents, ...orders]
          .map((r) => r.chargeId)
          .filter((c): c is string => !!c);
        const txns = await tx.ledgerEntry.findMany({
          where: { ref: { in: charges } },
          select: { txnId: true },
          distinct: ['txnId'],
        });
        await tx.ledgerEntry.deleteMany({
          where: { txnId: { in: txns.map((t) => t.txnId) } },
        });
        await tx.ticket.deleteMany({
          where: { order: { showId: { in: ids } } },
        });
        await tx.orderLine.deleteMany({
          where: { order: { showId: { in: ids } } },
        });
        await tx.order.deleteMany({ where: { showId: { in: ids } } });
        await tx.naiveTicket.deleteMany({ where: { showId: { in: ids } } });
        await tx.stripeEvent.deleteMany({
          where: { objectId: { in: intents.map((i) => i.id) } },
        });
        await tx.stubIntent.deleteMany({ where: { showId: { in: ids } } });
        await tx.hold.deleteMany({ where: { showId: { in: ids } } });
        await tx.seat.deleteMany({ where: { showId: { in: ids } } });
        await tx.show.deleteMany({ where: { id: { in: ids } } });
        // Bot fans exist only for races; once their rows are gone nothing points at them.
        // The age bound spares the bots of a race running right now, still in the queue.
        await tx.fan.deleteMany({
          where: {
            isBot: true,
            createdAt: { lt: new Date(now.getTime() - KEEP_MS) },
            holds: { none: {} },
            orders: { none: {} },
            naiveTickets: { none: {} },
          },
        });
      },
      { timeout: 60_000 },
    );

    await this.redis.del(
      ...ids.flatMap((id) => [
        qKey(id),
        qhbKey(id),
        admittedKey(id),
        diffKey(id),
        diffAtKey(id),
        diffVersionKey(id),
        botsKey(id),
      ]),
    );
    const cur = await this.redis.get(CURRENT_KEY);
    if (cur && ids.includes((JSON.parse(cur) as { real: string }).real)) {
      await this.redis.del(CURRENT_KEY, VIEW_KEY);
    }
    return ids.length;
  }
}

@Injectable()
export class RaceCleanupSchedule implements OnApplicationShutdown {
  private queue?: ReturnType<typeof makeQueue>;
  private worker?: ReturnType<typeof makeWorker>;

  constructor(
    private readonly job: RaceCleanupJob,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async start() {
    this.queue = makeQueue(QUEUES.raceCleanup);
    await this.queue.upsertJobScheduler(
      'race-cleanup',
      { every: DAY },
      { opts: KEEP_JOBS },
    );
    this.worker = makeWorker(QUEUES.raceCleanup, () =>
      this.job.run(this.clock.now()),
    );
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
