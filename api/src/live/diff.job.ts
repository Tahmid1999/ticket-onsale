import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { Emitter } from '@socket.io/redis-emitter';
import Redis from 'ioredis';
import { PrismaService } from '../prisma.service';
import { REDIS } from '../redis';
import { KEEP_JOBS, makeQueue, makeWorker, QUEUES } from '../queues';
import { DIFF_SHOWS, diffAtKey, diffKey } from '../seats/seat-events';
import type { SeatsMsg } from './apply-diff';

export const diffVersionKey = (showId: string) => `diffv:${showId}`;

// Seat changes are not sent as they happen. A sell-out is 500 seats changing in a few
// seconds; pushing each one would be 500 messages to every watching socket. Instead each
// show is flushed on a 250 ms tick as one message holding the latest status of every seat
// touched since the last tick.
@Injectable()
export class DiffJob {
  // The worker runs no socket server, so it publishes through Redis and the API replicas'
  // adapters deliver it to their own sockets.
  private readonly emitter: Emitter;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {
    this.emitter = new Emitter(redis);
  }

  async tick() {
    for (const showId of await this.redis.smembers(DIFF_SHOWS)) {
      await this.flush(showId);
    }
  }

  private async flush(showId: string) {
    // One MULTI so an id pushed in between is either in this batch or left for the next.
    // The next commit re-adds the show to the set.
    const res = await this.redis
      .multi()
      .lrange(diffKey(showId), 0, -1)
      .del(diffKey(showId))
      .srem(DIFF_SHOWS, showId)
      .getdel(diffAtKey(showId))
      .exec();
    const ids = [...new Set(res![0][1] as string[])];
    if (!ids.length) return;
    const at = Number(res![3][1] ?? Date.now());

    try {
      // Same snapshot for version and seats: v must not be ahead of the statuses it labels.
      const [seats, show] = await this.prisma.$transaction(
        [
          this.prisma.seat.findMany({
            where: { id: { in: ids } },
            select: { id: true, status: true },
          }),
          this.prisma.show.findUniqueOrThrow({
            where: { id: showId },
            select: { seatVersion: true },
          }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
      const from = Number((await this.redis.get(diffVersionKey(showId))) ?? 0);
      const msg: SeatsMsg = {
        showId,
        at,
        from,
        v: show.seatVersion,
        changed: seats.map((s) => [s.id, s.status]),
      };
      this.emitter.of('/live').to(`show:${showId}`).emit('seats', msg);
      await this.redis.set(diffVersionKey(showId), show.seatVersion);
    } catch (err) {
      // The ids are already off the list; put them back or no client would ever hear of them.
      await this.redis.rpush(diffKey(showId), ...ids);
      await this.redis.set(diffAtKey(showId), at);
      await this.redis.sadd(DIFF_SHOWS, showId);
      throw err;
    }
  }
}

@Injectable()
export class DiffSchedule implements OnApplicationShutdown {
  private queue?: ReturnType<typeof makeQueue>;
  private worker?: ReturnType<typeof makeWorker>;

  constructor(private readonly job: DiffJob) {}

  async start() {
    this.queue = makeQueue(QUEUES.diff);
    await this.queue.upsertJobScheduler(
      'diff-tick',
      { every: 250 },
      { opts: KEEP_JOBS },
    );
    this.worker = makeWorker(QUEUES.diff, () => this.job.tick());
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
