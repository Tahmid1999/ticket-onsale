import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from './clock';
import { PrismaService } from './prisma.service';
import { AppRedis, REDIS } from './redis';
import { LedgerService } from './ledger/ledger.service';
import { PaymentProviders } from './pay/payment-providers.service';
import { StubProvider } from './pay/stub.provider';
import { StubTickerJob, StubTickerSchedule } from './pay/stub-ticker.job';
import { AdmitJob, AdmitSchedule } from './queue/admit.job';
import { HoodBus } from './seats/hood-bus';
import { SeatEvents } from './seats/seat-events';
import { TicketsService } from './tickets/tickets.service';
import { RNG } from './queue/queue.service';

@Module({
  providers: [
    PrismaService,
    AdmitJob,
    LedgerService,
    TicketsService,
    SeatEvents,
    HoodBus,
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
