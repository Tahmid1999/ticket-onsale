import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from './clock';
import { PrismaService } from './prisma.service';
import { AppRedis, REDIS } from './redis';

@Module({
  providers: [
    PrismaService,
    { provide: REDIS, useClass: AppRedis },
    { provide: CLOCK, useClass: SystemClock },
  ],
})
export class WorkerModule {}
