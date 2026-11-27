import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from './clock';
import { PrismaService } from './prisma.service';
import { AppRedis, REDIS } from './redis';
import { LedgerService } from './ledger/ledger.service';
import { PaymentProviders } from './pay/payment-providers.service';
import { StubProvider } from './pay/stub.provider';
import { StubTickerJob, StubTickerSchedule } from './pay/stub-ticker.job';
import { AdmitJob, AdmitSchedule } from './queue/admit.job';
import { RNG } from './queue/queue.service';

@Module({
  providers: [
    PrismaService,
    AdmitJob,
    LedgerService,
    AdmitSchedule,
    StubProvider,
    PaymentProviders,
    StubTickerJob,
    StubTickerSchedule,
    { provide: RNG, useValue: Math.random },
    { provide: REDIS, useClass: AppRedis },
    { provide: CLOCK, useClass: SystemClock },
  ],
})
export class WorkerModule {}
