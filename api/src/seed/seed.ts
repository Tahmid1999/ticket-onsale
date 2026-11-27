import 'dotenv/config';
import { Inject, Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { CLOCK, SystemClock, type Clock } from '../clock';
import { BotsJob } from '../race/bots.job';
import { AppRedis, REDIS } from '../redis';
import { RolloverJob } from './rollover.job';
import { PrismaService } from '../prisma.service';
import { ShowsService } from '../shows/shows.service';
import { DemoSales, WEEK_MS } from './demo-sales';
import { ACTS, PROMOTER, VENUE } from './names';

@Injectable()
export class Seeder {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shows: ShowsService,
    private readonly sales: DemoSales,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async run() {
    // A seed on top of existing data would mix invented rows with real ones.
    if (await this.prisma.workspace.count()) {
      throw new Error('seed refused: the database already has a workspace');
    }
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
    return this.sales.sell(show.id);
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
    const sold = await app.get(Seeder).run();
    console.log(`seeded: ${sold} seats sold through the API`);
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
