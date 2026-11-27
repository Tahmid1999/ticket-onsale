import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { SweepSchedule } from './holds/sweep.job';
import { DiffSchedule } from './live/diff.job';
import { PayWorkers } from './pay/pay-workers';
import { StubTickerSchedule } from './pay/stub-ticker.job';
import { AdmitSchedule } from './queue/admit.job';
import { WorkerModule } from './worker.module';

async function main() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  await app.get(AdmitSchedule).start();
  await app.get(StubTickerSchedule).start();
  await app.get(SweepSchedule).start();
  await app.get(DiffSchedule).start();
  app.get(PayWorkers).start();
}

void main();
