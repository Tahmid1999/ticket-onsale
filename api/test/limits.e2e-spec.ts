import Redis from 'ioredis';
import { limit } from '../src/limits';
import { flushRedis } from './helpers';

describe('limit', () => {
  let redis: Redis;

  beforeAll(async () => {
    await flushRedis();
    redis = new Redis(process.env.REDIS_URL!);
  });

  afterAll(async () => {
    await redis.quit();
  });

  it('allows up to max, then refuses, and the key always has a TTL', async () => {
    expect(await limit(redis, 'a', 2, 60_000)).toBe(true);
    expect(await limit(redis, 'a', 2, 60_000)).toBe(true);
    expect(await limit(redis, 'a', 2, 60_000)).toBe(false);
    expect(await redis.pttl('lim:a')).toBeGreaterThan(0);
  });

  it('gives a TTL to a counter that already existed without one', async () => {
    await redis.set('lim:orphan', '5');
    expect(await redis.pttl('lim:orphan')).toBe(-1);
    await limit(redis, 'orphan', 10, 60_000);
    expect(await redis.pttl('lim:orphan')).toBeGreaterThan(0);
  });

  it('does not push the window out on later hits', async () => {
    await limit(redis, 'b', 10, 60_000);
    await redis.pexpire('lim:b', 5_000);
    await limit(redis, 'b', 10, 60_000);
    expect(await redis.pttl('lim:b')).toBeLessThanOrEqual(5_000);
  });
});
