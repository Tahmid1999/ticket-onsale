import 'dotenv/config';
import { assertProductionEnv } from './env';
import { NestFactory } from '@nestjs/core';
import { SweepSchedule } from './holds/sweep.job';
import { DiffSchedule } from './live/diff.job';
import { PayWorkers } from './pay/pay-workers';
import { StubTickerSchedule } from './pay/stub-ticker.job';
import { AdmitSchedule } from './queue/admit.job';
import { BotsWorker } from './race/bots.job';
import { ConnectJob } from './connect/connect.job';
import { RaceCleanupSchedule } from './race/race-cleanup.job';
import { RolloverSchedule } from './seed/rollover.job';
import { RefundRepairSchedule } from './money/refund-repair.job';
import { PayoutSchedule } from './money/payout.job';
import { ReconSchedule } from './recon/recon.job';
import { PurgeSchedule } from './purge/purge.job';
import { WorkerModule } from './worker.module';

async function main() {
  assertProductionEnv();
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  await app.get(AdmitSchedule).start();
  await app.get(StubTickerSchedule).start();
  await app.get(SweepSchedule).start();
  await app.get(DiffSchedule).start();
  app.get(PayWorkers).start();
  app.get(BotsWorker).start();
  app.get(ConnectJob).start();
  await app.get(RaceCleanupSchedule).start();
  await app.get(RolloverSchedule).start();
  await app.get(RefundRepairSchedule).start();
  await app.get(PayoutSchedule).start();
  await app.get(ReconSchedule).start();
  await app.get(PurgeSchedule).start();
}

void main();
