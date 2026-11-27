import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import Redis from 'ioredis';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { REDIS } from '../redis';
import { AdmissionService } from './admission.service';
import { admittedKey, PRESALE_SPAN, qhbKey, qKey } from './keys';

export const RNG = Symbol('RNG');

@Injectable()
export class QueueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly admission: AdmissionService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RNG) private readonly rng: () => number,
  ) {}

  private async loadShow(showId: string) {
    const show = await this.prisma.show.findUnique({ where: { id: showId } });
    if (!show) throw new NotFoundException('show not found');
    return show;
  }

  async join(showId: string, fanId: string) {
    const show = await this.loadShow(showId);
    const now = this.clock.now().getTime();
    if (await this.redis.sismember(admittedKey(showId), fanId)) {
      return { position: 0 };
    }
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

  async me(showId: string, fanId: string) {
    const show = await this.loadShow(showId);
    if (await this.redis.sismember(admittedKey(showId), fanId)) {
      return {
        state: 'admitted' as const,
        pass: this.admission.sign(fanId, showId),
      };
    }
    // XX: a member the job already dropped must rejoin, not be revived by a late poll.
    await this.redis.zadd(
      qhbKey(showId),
      'XX',
      this.clock.now().getTime(),
      fanId,
    );
    const rank = await this.redis.zrank(qKey(showId), fanId);
    if (rank === null) throw new NotFoundException('not in the queue');
    return {
      state: 'waiting' as const,
      position: rank + 1,
      aheadOf: rank,
      etaSec: Math.ceil(rank / show.admitPerSecond),
    };
  }
}
