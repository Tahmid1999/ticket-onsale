import type { TestingModule } from '@nestjs/testing';
import { FixedClock } from '../src/clock';
import { SweepSchedule } from '../src/holds/sweep.job';
import { DiffSchedule } from '../src/live/diff.job';
import { StubTickerSchedule } from '../src/pay/stub-ticker.job';
import { AdmitSchedule } from '../src/queue/admit.job';
import { makeQueue, makeWorker, QUEUES } from '../src/queues';
import { RaceCleanupSchedule } from '../src/race/race-cleanup.job';
import { RolloverSchedule } from '../src/seed/rollover.job';
import { bootWorker, flushRedis, resetDb } from './helpers';

const until = async (fn: () => boolean, ms = 20_000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 50));
  }
};

describe('finished jobs', () => {
  beforeAll(async () => {
    await resetDb();
    await flushRedis();
  });

  it('are trimmed on a fast scheduler', async () => {
    const queue = makeQueue(QUEUES.diff);
    let done = 0;
    const worker = makeWorker(QUEUES.diff, () => Promise.resolve(done++));
    try {
      await queue.upsertJobScheduler('trim-check', { every: 10 });
      await until(() => done >= 150);
      await queue.removeJobScheduler('trim-check');
      expect(await queue.getCompletedCount()).toBeLessThanOrEqual(100);
    } finally {
      await worker.close();
      await queue.obliterate({ force: true });
      await queue.close();
    }
  }, 30_000);

  it('are trimmed when they fail', async () => {
    const queue = makeQueue(QUEUES.bots);
    let failed = 0;
    const worker = makeWorker(
      QUEUES.bots,
      () => {
        throw new Error('no');
      },
      { concurrency: 50 },
    );
    worker.on('failed', () => failed++);
    try {
      await queue.addBulk(
        Array.from({ length: 1100 }, (_, i) => ({ name: 'x', data: { i } })),
      );
      await until(() => failed >= 1100);
      expect(await queue.getFailedCount()).toBeLessThanOrEqual(1000);
    } finally {
      await worker.close();
      await queue.obliterate({ force: true });
      await queue.close();
    }
  }, 30_000);

  it('carry the limits in every scheduler the worker registers', async () => {
    const worker: TestingModule = await bootWorker(new FixedClock());
    try {
      for (const s of [
        AdmitSchedule,
        StubTickerSchedule,
        SweepSchedule,
        DiffSchedule,
        RaceCleanupSchedule,
        RolloverSchedule,
      ]) {
        await worker.get(s).start();
      }
      for (const name of [
        QUEUES.admit,
        QUEUES.stub,
        QUEUES.sweep,
        QUEUES.diff,
        QUEUES.raceCleanup,
        QUEUES.rollover,
      ]) {
        const queue = makeQueue(name);
        const [s] = await queue.getJobSchedulers();
        await queue.close();
        expect(s.template?.opts).toMatchObject({
          removeOnComplete: { count: 100 },
          removeOnFail: { count: 1000 },
        });
      }
    } finally {
      await worker.close();
    }
  });
});
