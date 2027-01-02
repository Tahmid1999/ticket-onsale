import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Redis from 'ioredis';
import { PrismaService } from '../prisma.service';
import { REDIS } from '../redis';
import { TX_OPTIONS } from '../tx-options';

export const diffKey = (showId: string) => `diff:${showId}`;
// When the oldest waiting change was committed, so a client can tell how late a diff is.
export const diffAtKey = (showId: string) => `diffat:${showId}`;
// Which shows have ids waiting, so the diff job need not scan for keys.
export const DIFF_SHOWS = 'diff:shows';

export type Mark = (showId: string, seatIds: string[]) => Promise<void>;

@Injectable()
export class SeatEvents {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  // The version bump rides in the caller's transaction, but the diff push waits for the
  // commit: a rolled-back take must not tell sockets that a seat changed.
  async run<T>(
    fn: (tx: Prisma.TransactionClient, mark: Mark) => Promise<T>,
  ): Promise<T> {
    const changed = new Map<string, string[]>();
    const out = await this.prisma.$transaction(async (tx) => {
      const mark: Mark = async (showId, seatIds) => {
        await tx.show.update({
          where: { id: showId },
          data: { seatVersion: { increment: 1 } },
        });
        changed.set(showId, [...(changed.get(showId) ?? []), ...seatIds]);
      };
      return fn(tx, mark);
    }, TX_OPTIONS);
    for (const [showId, ids] of changed) {
      // A naive-store write can take a hold's seats between the sweeper's pick and its
      // release, which then marks nothing; RPUSH with no values is a Redis error.
      if (!ids.length) continue;
      await this.redis
        .multi()
        .rpush(diffKey(showId), ...ids)
        .setnx(diffAtKey(showId), Date.now())
        .sadd(DIFF_SHOWS, showId)
        .exec();
    }
    return out;
  }
}
