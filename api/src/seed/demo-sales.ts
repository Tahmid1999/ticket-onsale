import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { BotsJob } from '../race/bots.job';

export const WEEK_MS = 7 * 86_400_000;
const SETTLE_TIMEOUT_MS = 120_000;
const MAX_ROUNDS = 40;
// A round of bots at real speed is done in well under a minute when the worker admits them.
const SWARM_MS = 3 * 60_000;
// Bots buy 1 to 4 seats; stopping a little under the target keeps the count from
// overshooting while the last bots are still paying.
export const SLACK = 10;
const AVG_SEATS = 3;

export const seedTarget = () => Number(process.env.SEED_TARGET || 120);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Fills a show the way a crowd would: bots go through the public API (fan, queue, hold,
// pay, stub authorize) at real speed, so every row is an output of the code.
@Injectable()
export class DemoSales {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bots: BotsJob,
  ) {}

  async sell(showId: string) {
    const target = seedTarget();
    for (let round = 0; round < MAX_ROUNDS; round++) {
      await this.settled(showId);
      const sold = await this.prisma.seat.count({
        where: { showId, status: 'sold' },
      });
      if (sold >= target - SLACK) return sold;
      // Sized to what is missing, since bots that collide on the front seats buy less.
      const count = Math.max(1, Math.floor((target - sold) / AVG_SEATS));
      const tally = await this.bots.swarm(
        { showId, store: 'real', count },
        Date.now() + SWARM_MS,
        () => Promise.resolve(0),
      );
      // sold_out and gave_up mean the bot reached a seat map, so the API and the worker are
      // up; only a round where none did would end the same way forty times over.
      if (!tally.paid && !tally.sold_out && !tally.gave_up) {
        throw new Error(
          `no bot bought a seat on show ${showId} (${JSON.stringify(tally)}); ` +
            'are the API and the worker both up?',
        );
      }
    }
    throw new Error(
      `show ${showId} did not reach ${target - SLACK} sold seats`,
    );
  }

  // Bots leave right after authorizing; the capture, the sold seat and the ledger rows land
  // a moment later through the worker, and the count is only final once they have.
  private async settled(showId: string) {
    const end = Date.now() + SETTLE_TIMEOUT_MS;
    for (;;) {
      const [{ busy }] = await this.prisma.$queryRaw<{ busy: boolean }[]>`
        SELECT
          EXISTS (SELECT 1 FROM "Seat" WHERE "showId" = ${showId} AND status = 'paying')
          OR EXISTS (SELECT 1 FROM "StubIntent" WHERE "showId" = ${showId}
                AND (status IN ('processing', 'requires_capture') OR "pendingEvent" IS NOT NULL))
          OR EXISTS (SELECT 1 FROM "StubIntent" i JOIN "StripeEvent" e ON e."objectId" = i.id
                WHERE i."showId" = ${showId} AND e."processedAt" IS NULL)
          OR EXISTS (SELECT 1 FROM "Order" WHERE "showId" = ${showId}
                AND payment = 'authorized') AS busy`;
      if (!busy) return;
      if (Date.now() > end) throw new Error(`show ${showId} did not settle`);
      await sleep(500);
    }
  }
}
