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
import { CaptureJob } from './pay/capture.job';
import { FinishService } from './pay/finish.service';
import { PayQueues } from './pay/pay-queues';
import { PayWorkers } from './pay/pay-workers';
import { SweepJob, SweepSchedule } from './holds/sweep.job';
import { WebhookJob } from './pay/webhook.job';
import { DiffJob, DiffSchedule } from './live/diff.job';
import { BotsJob, BotsWorker } from './race/bots.job';
import { ConnectJob } from './connect/connect.job';
import { ConnectService } from './connect/connect.service';
import { NaiveService } from './race/naive.service';
import { RaceCleanupJob, RaceCleanupSchedule } from './race/race-cleanup.job';

import { DemoSales } from './seed/demo-sales';
import { RolloverJob, RolloverSchedule } from './seed/rollover.job';
import { ShowsService } from './shows/shows.service';
import { AuditService } from './audit/audit.service';
import {
  RefundRepairJob,
  RefundRepairSchedule,
} from './money/refund-repair.job';
import { RefundsService } from './money/refunds.service';
import { PayoutJob, PayoutSchedule } from './money/payout.job';
import { PayoutsService } from './money/payouts.service';
import { ReconJob, ReconSchedule } from './recon/recon.job';
import { ReconService } from './recon/recon.service';
import { StripeLister } from './recon/stripe-lister';
import { PurgeJob, PurgeSchedule } from './purge/purge.job';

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
    PayQueues,
    FinishService,
    WebhookJob,
    CaptureJob,
    PayWorkers,
    SweepJob,
    SweepSchedule,
    DiffJob,
    DiffSchedule,
    NaiveService,
    BotsJob,
    BotsWorker,
    ConnectService,
    ConnectJob,
    RaceCleanupJob,
    RaceCleanupSchedule,
    ShowsService,
    DemoSales,
    RolloverJob,
    RolloverSchedule,
    AuditService,
    RefundsService,
    RefundRepairJob,
    RefundRepairSchedule,
    PayoutsService,
    PayoutJob,
    PayoutSchedule,
    StripeLister,
    ReconService,
    ReconJob,
    ReconSchedule,
    PurgeJob,
    PurgeSchedule,
    { provide: RNG, useValue: Math.random },
    { provide: REDIS, useClass: AppRedis },
    { provide: CLOCK, useClass: SystemClock },
  ],
})
export class WorkerModule {}
