import Redis from 'ioredis';

// Fixed window: the first hit starts the clock. Real Redis time on purpose, a FixedClock
// cannot expire a Redis key. INCR and PEXPIRE NX run in one MULTI so a crash between them
// cannot leave a counter without a TTL; NX also repairs a key that already lacks one.
export async function limit(
  redis: Redis,
  key: string,
  max: number,
  windowMs: number,
): Promise<boolean> {
  const k = `lim:${key}`;
  const res = await redis.multi().incr(k).pexpire(k, windowMs, 'NX').exec();
  const n = res![0][1] as number;
  return n <= max;
}
