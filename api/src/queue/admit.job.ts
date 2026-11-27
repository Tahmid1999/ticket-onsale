import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { REDIS } from '../redis';
import { KEEP_JOBS, makeQueue, makeWorker, QUEUES } from '../queues';
import {
  admittedKey,
  HEARTBEAT_TTL_MS,
  MOVED_CHANNEL,
  qhbKey,
  qKey,
} from './keys';
import { PASS_MS } from './admission.service';

@Injectable()
export class AdmitJob {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async tick() {
    const now = this.clock.now();
    const shows = await this.prisma.show.findMany({
      where: { onSaleAt: { lte: now }, endedAt: null },
      select: { id: true, admitPerSecond: true },
    });
    for (const show of shows) {
      await this.redis.zremrangebyscore(
        admittedKey(show.id),
        '-inf',
        now.getTime() - PASS_MS,
      );
      if (!(await this.redis.exists(qKey(show.id)))) continue;
      const stale = await this.redis.zrangebyscore(
        qhbKey(show.id),
        '-inf',
        `(${now.getTime() - HEARTBEAT_TTL_MS}`,
      );
      if (stale.length) {
        await this.redis.zrem(qKey(show.id), ...stale);
        await this.redis.zrem(qhbKey(show.id), ...stale);
      }
      const popped = await this.redis.zpopmin(
        qKey(show.id),
        show.admitPerSecond,
      );
      // zpopmin returns member, score pairs.
      const admitted = popped.filter((_, i) => i % 2 === 0);
      if (admitted.length) {
        await this.redis.zrem(qhbKey(show.id), ...admitted);
        await this.redis.zadd(
          admittedKey(show.id),
          ...admitted.flatMap((id) => [now.getTime(), id]),
        );
      }
      if (stale.length || admitted.length) {
        await this.redis.publish(
          MOVED_CHANNEL,
          JSON.stringify({ showId: show.id }),
        );
      }
    }
  }
}

@Injectable()
export class AdmitSchedule implements OnApplicationShutdown {
  private queue?: ReturnType<typeof makeQueue>;
  private worker?: ReturnType<typeof makeWorker>;

  constructor(private readonly job: AdmitJob) {}

  async start() {
    this.queue = makeQueue(QUEUES.admit);
    await this.queue.upsertJobScheduler(
      'admit-tick',
      { every: 1000 },
      { opts: KEEP_JOBS },
    );
    this.worker = makeWorker(QUEUES.admit, () => this.job.tick());
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
