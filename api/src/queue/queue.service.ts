import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import Redis from 'ioredis';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { REDIS } from '../redis';
import { AdmissionService, PASS_MS } from './admission.service';
import { admittedKey, MOVED_CHANNEL, PRESALE_SPAN, qhbKey, qKey } from './keys';

export const RNG = Symbol('RNG');

type QueueShow = {
  onSaleAt: Date;
  admitPerSecond: number;
  endedAt: Date | null;
};

// Every waiting fan polls `me`, and a race puts 4,000 bots in two queues at once: without
// this each poll is a Postgres read for three columns that do not change. Wall time, not
// CLOCK, because this is about load; a second of staleness only delays the 404 once a show
// has ended.
const SHOW_CACHE_MS = 1000;
const SHOW_CACHE_MAX = 500;

export type Place =
  { admittedAt: number } | { position: number; etaSec: number };

@Injectable()
export class QueueService {
  private readonly shows = new Map<string, { show: QueueShow; at: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly admission: AdmissionService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RNG) private readonly rng: () => number,
  ) {}

  private async loadShow(showId: string) {
    const hit = this.shows.get(showId);
    let show = hit && Date.now() - hit.at < SHOW_CACHE_MS ? hit.show : null;
    if (!show) {
      show = await this.prisma.show.findUnique({
        where: { id: showId },
        select: { onSaleAt: true, admitPerSecond: true, endedAt: true },
      });
      if (!show) throw new NotFoundException('show not found');
      // One entry per show is tiny, but race shows are new every minute.
      if (this.shows.size >= SHOW_CACHE_MAX) this.shows.clear();
      this.shows.set(showId, { show, at: Date.now() });
    }
    // Nothing admits from an ended show, so a waiting fan there would wait forever.
    if (show.endedAt && show.endedAt <= this.clock.now()) {
      throw new NotFoundException({ error: 'show_ended' });
    }
    return show;
  }

  private async admittedAt(showId: string, fanId: string) {
    const at = await this.redis.zscore(admittedKey(showId), fanId);
    return at === null ? null : Number(at);
  }

  async join(showId: string, fanId: string) {
    const show = await this.loadShow(showId);
    const now = this.clock.now().getTime();
    const at = await this.admittedAt(showId, fanId);
    if (at !== null && now < at + PASS_MS) return { position: 0 };
    // A lapsed admission goes to the back like anyone arriving now.
    if (at !== null) await this.redis.zrem(admittedKey(showId), fanId);
    // Before the sale everyone gets a random place, so arriving early buys nothing.
    const score =
      now < show.onSaleAt.getTime()
        ? this.rng() * PRESALE_SPAN
        : PRESALE_SPAN + now;
    await this.redis.zadd(qKey(showId), 'NX', score, fanId);
    await this.redis.zadd(qhbKey(showId), now, fanId);
    const rank = await this.redis.zrank(qKey(showId), fanId);
    return { position: rank! + 1 };
  }

  // Nothing records which queues a fan is in, so every show still on is tried.
  async leaveAll(fanId: string) {
    const shows = await this.prisma.show.findMany({
      where: { endedAt: null },
      select: { id: true },
    });
    for (const { id } of shows) {
      const left = await this.redis.zrem(qKey(id), fanId);
      await this.redis.zrem(qhbKey(id), fanId);
      await this.redis.zrem(admittedKey(id), fanId);
      if (left) {
        await this.redis.publish(MOVED_CHANNEL, JSON.stringify({ showId: id }));
      }
    }
  }

  async me(showId: string, fanId: string) {
    const show = await this.loadShow(showId);
    const now = this.clock.now().getTime();
    // One MULTI: read one by one, a tick that moves the fan in between makes both the
    // admission and the place come back empty, and a fan just let in is told to rejoin.
    // XX: a member the job already dropped must rejoin, not be revived by a late poll.
    const res = await this.redis
      .multi()
      .zscore(admittedKey(showId), fanId)
      .zadd(qhbKey(showId), 'XX', now, fanId)
      .zrank(qKey(showId), fanId)
      .exec();
    const at = res![0][1] as string | null;
    const rank = res![2][1] as number | null;
    if (at !== null) {
      if (now >= Number(at) + PASS_MS) {
        throw new NotFoundException('admission ended, join again');
      }
      return {
        state: 'admitted' as const,
        pass: this.admission.sign(fanId, showId, new Date(Number(at))),
      };
    }
    if (rank === null) throw new NotFoundException('not in the queue');
    return {
      state: 'waiting' as const,
      position: rank + 1,
      aheadOf: rank,
      etaSec: Math.ceil(rank / show.admitPerSecond),
    };
  }

  // Every fan of one replica in a single round trip. A push pass runs each second, and one
  // read per socket filled the thread. It reads the whole line, which is why a poll for one
  // fan stays on ZRANK. Fans with no place are left out.
  async places(showId: string, fanIds: string[]) {
    const show = await this.loadShow(showId);
    const now = this.clock.now().getTime();
    const res = await this.redis
      .multi()
      .zmscore(admittedKey(showId), ...fanIds)
      .zadd(qhbKey(showId), 'XX', ...fanIds.flatMap((id) => [now, id]))
      .zrange(qKey(showId), 0, -1)
      .exec();
    const admitted = res![0][1] as (string | null)[];
    const ranks = new Map((res![2][1] as string[]).map((id, i) => [id, i]));
    const places = new Map<string, Place>();
    fanIds.forEach((id, i) => {
      const at = admitted[i];
      const rank = ranks.get(id);
      if (at !== null) {
        if (now < Number(at) + PASS_MS)
          places.set(id, { admittedAt: Number(at) });
      } else if (rank !== undefined) {
        places.set(id, {
          position: rank + 1,
          etaSec: Math.ceil(rank / show.admitPerSecond),
        });
      }
    });
    return places;
  }
}
