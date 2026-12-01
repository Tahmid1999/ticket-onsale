import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import Redis from 'ioredis';
import { PrismaService } from './prisma.service';
import { REDIS } from './redis';

@Controller('health')
export class HealthController {
  constructor(
    private prisma: PrismaService,
    @Inject(REDIS) private redis: Redis,
  ) {}

  @Get()
  async check() {
    const postgres = await this.prisma.$queryRaw`SELECT 1`.then(
      () => 'ok',
      () => 'down',
    );
    const redis = await this.redis.ping().then(
      () => 'ok',
      () => 'down',
    );
    const body = { postgres, redis };
    if (postgres !== 'ok' || redis !== 'ok')
      throw new ServiceUnavailableException(body);
    return body;
  }
}
