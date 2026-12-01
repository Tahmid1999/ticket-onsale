import { execSync } from 'node:child_process';
import { SweepSchedule } from '../src/holds/sweep.job';
import { DiffSchedule } from '../src/live/diff.job';
import { PayWorkers } from '../src/pay/pay-workers';
import { StubTickerSchedule } from '../src/pay/stub-ticker.job';
import { AdmitSchedule } from '../src/queue/admit.job';
import { BotsWorker } from '../src/race/bots.job';
import { RaceCleanupSchedule } from '../src/race/race-cleanup.job';
import { bootApi, bootWorker, flushRedis, resetDb } from './helpers';

// What web/e2e runs against: one API on 4130 plus the worker in one process, on
// tickets_test and Redis db 1 (helpers.ts switches the env on import).
async function main() {
  process.env.PAY_PROVIDER_FOR_HUMANS = 'stub';
  execSync('npx prisma migrate deploy', { stdio: 'inherit' });
  await resetDb();
  await flushRedis();

  // The real-mode stub draw abandons 1 payment in 20 and can sit in processing for 15 s,
  // so a browser test would fail at random. 0.1 always authorizes, after 1.2 s.
  const api = await bootApi({ port: 4130, rng: () => 0.1 });
  api.enableShutdownHooks();
  const worker = await bootWorker();
  worker.enableShutdownHooks();
  await worker.get(AdmitSchedule).start();
  await worker.get(StubTickerSchedule).start();
  await worker.get(SweepSchedule).start();
  await worker.get(DiffSchedule).start();
  worker.get(PayWorkers).start();
  worker.get(BotsWorker).start();
  await worker.get(RaceCleanupSchedule).start();
  console.log('web e2e api on :4130');
}

void main();
