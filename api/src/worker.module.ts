import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from './clock';
import { PrismaService } from './prisma.service';
import { AppRedis, REDIS } from './redis';
import { AdmitJob, AdmitSchedule } from './queue/admit.job';

@Module({
  providers: [
    PrismaService,
    AdmitJob,
    AdmitSchedule,
    { provide: REDIS, useClass: AppRedis },
    { provide: CLOCK, useClass: SystemClock },
  ],
})
export class WorkerModule {}
