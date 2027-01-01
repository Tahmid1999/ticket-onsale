import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { CLOCK, SystemClock } from './clock';
import { HealthController } from './health.controller';
import { ShowsController } from './shows/shows.controller';
import { ShowsService } from './shows/shows.service';
import { PrismaService } from './prisma.service';
import { AppRedis, REDIS } from './redis';
import { FansController } from './fans/fans.controller';
import { FansService } from './fans/fans.service';
import { MyDataService } from './fans/my-data.service';
import { AdmissionGuard } from './queue/admission.guard';
import { AdmissionService } from './queue/admission.service';
import { QueueController } from './queue/queue.controller';
import { LedgerService } from './ledger/ledger.service';
import { PaymentProviders } from './pay/payment-providers.service';
import { StubController } from './pay/stub.controller';
import { StubProvider } from './pay/stub.provider';
import { QueueService, RNG } from './queue/queue.service';
import { HoldsController } from './holds/holds.controller';
import { HoldsService } from './holds/holds.service';
import { HoodBus } from './seats/hood-bus';
import { SeatEvents } from './seats/seat-events';
import { FanGuard } from './fans/fan.guard';
import { TicketsController } from './tickets/tickets.controller';
import { TicketsService } from './tickets/tickets.service';
import { PayController } from './pay/pay.controller';
import { PayQueues } from './pay/pay-queues';
import { WebhookController } from './pay/webhook.controller';
import { LiveGateway } from './live/live.gateway';
import { NaiveController } from './race/naive.controller';
import { NaiveService } from './race/naive.service';
import { HoodController } from './hood/hood.controller';
import { HoodStream } from './hood/hood-stream';
import { OpsController } from './ops/ops.controller';
import { RaceController } from './race/race.controller';
import { RaceService } from './race/race.service';
import { AuditService } from './audit/audit.service';
import { MembersController } from './org/members.controller';
import { MembersService } from './org/members.service';
import { OrgGuard } from './org/org.guard';
import { WorkspacesController } from './org/workspaces.controller';
import { WorkspacesService } from './org/workspaces.service';
import { TenantInterceptor } from './tenancy/tenant.interceptor';
import { RefundsController } from './money/refunds.controller';
import { RefundsService } from './money/refunds.service';
import { PayoutsController } from './money/payouts.controller';
import { FinishService } from './pay/finish.service';
import { ReconController } from './recon/recon.controller';
import { ReconService } from './recon/recon.service';
import { StripeLister } from './recon/stripe-lister';
import { PayoutsService } from './money/payouts.service';
import { DashboardController } from './org/dashboard.controller';
import { DashboardService } from './org/dashboard.service';
import { DoorBatchService } from './door/door-batch.service';
import { DoorController } from './door/door.controller';
import { DoorGuard } from './door/door.guard';
import { DoorOrgController } from './door/door-org.controller';
import { DoorPanelService } from './door/door-panel.service';
import { DoorService } from './door/door.service';

@Module({
  controllers: [
    HealthController,
    ShowsController,
    FansController,
    QueueController,
    StubController,
    HoldsController,
    TicketsController,
    PayController,
    WebhookController,
    NaiveController,
    RaceController,
    OpsController,
    HoodController,
    MembersController,
    WorkspacesController,
    RefundsController,
    PayoutsController,
    ReconController,
    DashboardController,
    DoorController,
    DoorOrgController,
  ],
  providers: [
    PrismaService,
    ShowsService,
    FansService,
    MyDataService,
    QueueService,
    LedgerService,
    AuditService,
    MembersService,
    WorkspacesService,
    RefundsService,
    PayoutsService,
    DashboardService,
    DoorService,
    DoorBatchService,
    DoorPanelService,
    DoorGuard,
    OrgGuard,
    SeatEvents,
    HoodBus,
    HoodStream,
    HoldsService,
    TicketsService,
    FanGuard,
    AdmissionService,
    AdmissionGuard,
    StubProvider,
    PaymentProviders,
    PayQueues,
    FinishService,
    StripeLister,
    ReconService,
    LiveGateway,
    NaiveService,
    RaceService,
    JwtService,
    { provide: RNG, useValue: Math.random },
    { provide: REDIS, useClass: AppRedis },
    { provide: CLOCK, useClass: SystemClock },
    { provide: APP_INTERCEPTOR, useClass: TenantInterceptor },
  ],
  exports: [
    PrismaService,
    AuditService,
    ShowsService,
    AdmissionGuard,
    PaymentProviders,
    REDIS,
    CLOCK,
  ],
})
export class AppModule {}
