import { createHash } from 'node:crypto';
import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { limit } from '../limits';
import { PrismaService } from '../prisma.service';
import { PURGED_FAN } from '../purge/purge.job';
import { REDIS } from '../redis';

export const HOUR = 3_600_000;

// Salted so a leaked fans table does not give away addresses.
export const ipHash = (ip: string) =>
  createHash('sha256')
    .update(ip + process.env.COOKIE_SECRET)
    .digest('hex');

@Injectable()
export class FansService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  // An erased guest keeps a row for the orders that point at it, but its cookie is dead.
  find(id: string) {
    return this.prisma.fan.findUnique({
      where: { id, ipHash: { not: PURGED_FAN.ipHash } },
    });
  }

  // Race bots all come from the worker's one address, so the per-IP limit would stop them
  // at ten; the bot key is what lets them past it.
  async createGuest(ip: string, isBot = false) {
    const hash = ipHash(ip);
    if (!isBot && !(await limit(this.redis, `fans:${hash}`, 10, HOUR))) {
      throw new HttpException(
        'too many new guests',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const digits = String(Math.floor(Math.random() * 10_000)).padStart(4, '0');
    return this.prisma.fan.create({
      data: { displayName: `Guest ${digits}`, ipHash: hash, isBot },
    });
  }
}
