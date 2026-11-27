import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from './clock';
import { PrismaService } from './prisma.service';
import { AppRedis, REDIS } from './redis';
import { LedgerService } from './ledger/ledger.service';
import { AdmitJob, AdmitSchedule } from './queue/admit.job';

@Module({
  providers: [
    PrismaService,
    AdmitJob,
    LedgerService,
    AdmitSchedule,
    { provide: REDIS, useClass: AppRedis },
    { provide: CLOCK, useClass: SystemClock },
  ],
})
export class WorkerModule {}
