import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { diffVersionKey } from '../src/live/diff.job';
import { admittedKey, qhbKey, qKey } from '../src/queue/keys';
import { DIFF_SHOWS, diffAtKey, diffKey } from '../src/seats/seat-events';
import { flushRedis, resetDb } from './helpers';

const script = resolve(__dirname, '../../load/setup.mjs');

// The env is passed on by hand: inside Jest it is a copy, and a child process started without
// it would get the real one, which does not point at the test database.
async function setup(...args: string[]) {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [script, ...args],
    { env: process.env },
  );
  return stdout.trim();
}

describe('cleaning up after a load test', () => {
  const db = new PrismaClient();
  const redis = new Redis(process.env.REDIS_URL!);

  beforeAll(async () => {
    await resetDb();
    await flushRedis();
  });
  afterAll(async () => {
    await db.$disconnect();
    await redis.quit();
  });

  it('removes every guest of the run, also those who never held a seat', async () => {
    const guest = (ipHash: string, isBot = true, createdAt = new Date()) =>
      db.fan.create({
        data: { displayName: 'Guest 0001', ipHash, isBot, createdAt },
      });
    const hourAgo = new Date(Date.now() - 3_600_000);
    const showId = await setup();
    const buyer = await guest('load box');
    await db.hold.create({
      data: {
        showId,
        fanId: buyer.id,
        seatIds: [],
        provider: 'stub',
        status: 'released',
      },
    });
    await guest('load box');

    const keep = {
      raceBot: await guest('worker'),
      person: await guest('load box', false),
      earlierRun: await guest('load box', true, hourAgo),
    };
    await setup('--clean', showId);

    const left = await db.fan.findMany({ select: { id: true } });
    expect(left.map((f) => f.id).sort()).toEqual(
      Object.values(keep)
        .map((f) => f.id)
        .sort(),
    );
  });

  it('leaves nothing about the show in Redis', async () => {
    const showId = await setup();
    for (const key of [qKey, qhbKey, admittedKey]) {
      await redis.zadd(key(showId), 1, 'fan');
    }
    await redis.rpush(diffKey(showId), 'seat');
    await redis.set(diffAtKey(showId), 1);
    await redis.set(diffVersionKey(showId), 1);
    await redis.sadd(DIFF_SHOWS, showId);
    await redis.zadd(qKey('another'), 1, 'fan');

    await setup('--clean', showId);

    expect(await redis.keys('*')).toEqual([qKey('another')]);
  });
});
