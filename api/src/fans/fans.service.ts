import { createHash } from 'node:crypto';
import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { limit } from '../limits';
import { PrismaService } from '../prisma.service';
import { REDIS } from '../redis';

const HOUR = 3_600_000;

@Injectable()
export class FansService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  find(id: string) {
    return this.prisma.fan.findUnique({ where: { id } });
  }

  async createGuest(ip: string) {
    const ipHash = createHash('sha256')
      .update(ip + process.env.COOKIE_SECRET)
      .digest('hex');
    if (!(await limit(this.redis, `fans:${ipHash}`, 10, HOUR))) {
      throw new HttpException(
        'too many new guests',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const digits = String(Math.floor(Math.random() * 10_000)).padStart(4, '0');
    return this.prisma.fan.create({
      data: { displayName: `Guest ${digits}`, ipHash, isBot: false },
    });
  }
}
