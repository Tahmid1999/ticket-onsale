import type { PrismaService } from '../prisma.service';
import type { BotsJob } from '../race/bots.job';
import { DemoSales } from './demo-sales';

describe('DemoSales', () => {
  it('fails, instead of looping, when no bot gets through', async () => {
    const prisma = {
      $queryRaw: () => Promise.resolve([{ busy: false }]),
      seat: { count: () => Promise.resolve(0) },
    } as unknown as PrismaService;
    const swarm = jest.fn().mockResolvedValue({
      paid: 0,
      sold_out: 0,
      gave_up: 0,
      turned_away: 0,
      timed_out: 40,
      failed: 0,
    });
    const sales = new DemoSales(prisma, { swarm } as unknown as BotsJob);
    await expect(sales.sell('show1')).rejects.toThrow(/no bot bought/);
    expect(swarm).toHaveBeenCalledTimes(1);
  });

  it.each(['sold_out', 'gave_up'] as const)(
    'keeps going when every bot ended %s, since each reached a seat map',
    async (outcome) => {
      const counts = [0, 115];
      const prisma = {
        $queryRaw: () => Promise.resolve([{ busy: false }]),
        seat: { count: () => Promise.resolve(counts.shift()) },
      } as unknown as PrismaService;
      const swarm = jest.fn().mockResolvedValue({
        paid: 0,
        sold_out: 0,
        gave_up: 0,
        turned_away: 0,
        timed_out: 0,
        failed: 0,
        [outcome]: 30,
      });
      const sales = new DemoSales(prisma, { swarm } as unknown as BotsJob);
      await expect(sales.sell('show1')).resolves.toBe(115);
      expect(swarm).toHaveBeenCalledTimes(1);
    },
  );
});
