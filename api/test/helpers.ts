import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { listen } from '../src/listen';
import { RNG } from '../src/queue/queue.service';
import { CLOCK, FixedClock } from '../src/clock';
import { WorkerModule } from '../src/worker.module';
import { useTestEnv } from './env';

useTestEnv();

export async function bootApi(
  opts: { clock?: FixedClock; port?: number; rng?: () => number } = {},
) {
  const builder = Test.createTestingModule({ imports: [AppModule] });
  if (opts.clock) builder.overrideProvider(CLOCK).useValue(opts.clock);
  if (opts.rng) builder.overrideProvider(RNG).useValue(opts.rng);
  const app: INestApplication = (await builder.compile()).createNestApplication(
    { rawBody: true },
  );
  setupApp(app);
  // Two replicas in one test need real sockets; a single app is driven through supertest instead.
  await app.init();
  if (opts.port) await listen(app.getHttpServer() as Server, opts.port);
  return app;
}

export async function bootWorker(clock?: FixedClock) {
  const builder = Test.createTestingModule({ imports: [WorkerModule] });
  if (clock) builder.overrideProvider(CLOCK).useValue(clock);
  const mod = await builder.compile();
  // Typed as an app so a spec can hold it next to the API; it is only ever used as a context.
  return (await mod.init()) as TestingModule & INestApplication;
}

// Truncating needs to_owner; the runtime role has no TRUNCATE grant.
export async function resetDb() {
  const db = new PrismaClient({
    datasources: { db: { url: process.env.OWNER_DATABASE_URL } },
  });
  try {
    const rows = await db.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    const list = rows.map((r) => `"${r.tablename}"`).join(', ');
    await db.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
  } finally {
    await db.$disconnect();
  }
}

export async function flushRedis() {
  const redis = new Redis(process.env.REDIS_URL!);
  await redis.flushdb();
  await redis.quit();
}
