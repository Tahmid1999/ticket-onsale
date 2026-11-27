import 'dotenv/config';
import { Inject, Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { CLOCK, SystemClock, type Clock } from '../clock';
import { BotsJob } from '../race/bots.job';
import { AppRedis, REDIS } from '../redis';
import { RolloverJob } from './rollover.job';
import { PrismaService } from '../prisma.service';
import { ShowsService } from '../shows/shows.service';
import { DemoSales, seedTarget, SLACK, WEEK_MS } from './demo-sales';
import { ACTS, PROMOTER, VENUE } from './names';

export type SeedState = 'fresh' | 'resumed' | 'complete';

@Injectable()
export class Seeder {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shows: ShowsService,
    private readonly sales: DemoSales,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // A rerun must tell three states apart. A first run that lost the API halfway leaves a
  // workspace and a show below target; calling that "already seeded" would hide a
  // half-sold demo, so it finishes the selling instead.
  async run(): Promise<{ state: SeedState; sold: number }> {
    const existing = await this.prisma.workspace.findFirst();
    if (existing) return this.finish(existing.isSeeded);
    const now = this.clock.now();
    const ws = await this.prisma.workspace.create({
      data: {
        slug: 'tannhoff-live',
        name: PROMOTER,
        isSeeded: true,
      },
    });
    const venue = await this.prisma.venue.create({
      data: { workspaceId: ws.id, template: 'theatre500', name: VENUE },
    });
    const show = await this.shows.createShow({
      workspaceId: ws.id,
      venueId: venue.id,
      title: ACTS[0],
      startsAt: new Date(now.getTime() + WEEK_MS),
      // On sale from the first second, so the buy link works as soon as the seed ends.
      onSaleAt: now,
      mode: 'real',
      kind: 'onsale',
    });
    return { state: 'fresh', sold: await this.sales.sell(show.id) };
  }

  private async finish(
    seeded: boolean,
  ): Promise<{ state: SeedState; sold: number }> {
    // Anything else in the database is not ours to add sales to.
    const show =
      seeded &&
      (await this.prisma.show.findFirst({
        where: { kind: 'onsale', mode: 'real', endedAt: null },
        orderBy: { startsAt: 'desc' },
      }));
    if (!show) {
      throw new Error(
        'seed refused: the database has a workspace but no open seeded show',
      );
    }
    const before = await this.prisma.seat.count({
      where: { showId: show.id, status: 'sold' },
    });
    const sold = await this.sales.sell(show.id);
    const complete = before >= seedTarget() - SLACK;
    return { state: complete ? 'complete' : 'resumed', sold };
  }
}

@Module({
  providers: [
    PrismaService,
    ShowsService,
    BotsJob,
    DemoSales,
    RolloverJob,
    Seeder,
    { provide: REDIS, useClass: AppRedis },
    { provide: CLOCK, useClass: SystemClock },
  ],
})
export class SeedModule {}

async function main() {
  const app = await NestFactory.createApplicationContext(SeedModule);
  try {
    const { state, sold } = await app.get(Seeder).run();
    console.log(
      state === 'complete'
        ? `already seeded: ${sold} seats sold`
        : `seeded (${state}): ${sold} seats sold through the API`,
    );
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  // Usage: needs the API and the worker running at PUBLIC_API_URL, with BOT_KEY set on all.
  void main();
}
