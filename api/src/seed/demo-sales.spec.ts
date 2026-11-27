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
});
