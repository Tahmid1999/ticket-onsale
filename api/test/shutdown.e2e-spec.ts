import { PayWorkers } from '../src/pay/pay-workers';
import { bootWorker } from './helpers';
import { PayWorld } from './pay-world';

// What a deploy does: the old worker is told to stop while payments come in, then a new one starts.
describe('worker shutdown', () => {
  const w = new PayWorld();

  beforeAll(async () => {
    await w.start();
    w.get(PayWorkers).start();
  }, 30_000);
  afterAll(() => w.stop());

  const waitsForLock = async () => {
    const [{ n }] = await w.db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    return n;
  };

  it('finishes the sale it is in the middle of, and the next worker captures it', async () => {
    const { show, byLabel } = await w.show();
    const f = await w.fan();
    const holdId = await w.take(f, show.id, [byLabel('C-1-01').id]);
    expect((await w.pay(f, holdId)).status).toBe(201);
    await w.authorize(holdId);

    const { closing } = await w.db.$transaction(
      async (tx) => {
        // A sale begins with an update of its hold, so this lock stops it right there.
        await tx.$queryRaw`SELECT 1 FROM "Hold" WHERE id = ${holdId} FOR UPDATE`;
        await w.tick();
        await w.until(waitsForLock);
        // In an object: a bare promise would be awaited here, while the sale still waits for us.
        return { closing: w.worker.close() };
      },
      { timeout: 20_000 },
    );
    await closing;
    w.worker = await bootWorker(w.clock);
    const hold = await w.db.hold.findUniqueOrThrow({ where: { id: holdId } });
    expect(hold.status).toBe('sold');

    w.get(PayWorkers).start();
    await w.until(() =>
      w.db.order.findFirst({ where: { holdId, payment: 'captured' } }),
    );
    await w.expectBalanced();
  }, 30_000);
});
