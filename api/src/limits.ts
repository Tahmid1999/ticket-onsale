import Redis from 'ioredis';

// Fixed window: the first hit starts the clock. Real Redis time on purpose, a FixedClock
// cannot expire a Redis key.
export async function limit(
  redis: Redis,
  key: string,
  max: number,
  windowMs: number,
): Promise<boolean> {
  const k = `lim:${key}`;
  const n = await redis.incr(k);
  if (n === 1) await redis.pexpire(k, windowMs);
  return n <= max;
}
