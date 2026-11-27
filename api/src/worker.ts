import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AdmitSchedule } from './queue/admit.job';
import { WorkerModule } from './worker.module';

async function main() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  await app.get(AdmitSchedule).start();
}

void main();
