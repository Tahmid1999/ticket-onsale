import Redis from 'ioredis';
import { PrismaService } from '../src/prisma.service';
import { ShowsService } from '../src/shows/shows.service';
import { resetDb } from './helpers';

const DAY = 86_400_000;

// web/e2e/global-setup.ts runs this once per test run, against the server that
// web-e2e-server.ts started. The last line of output is JSON: the show ids, and the Redis
// URL the tests use to reset the guest limit.
async function main() {
  await resetDb();
  const redis = new Redis(process.env.REDIS_URL!);
  // Not FLUSHDB: the running worker keeps its BullMQ schedulers in this db. Only the
  // counters go, or a second run within the hour hits the 10 guests per IP limit.
  const counters = await redis.keys('lim:*');
  if (counters.length) await redis.del(...counters);
  await redis.quit();

  const db = new PrismaService();
  const workspace = await db.workspace.create({
    data: { slug: 'e2e', name: 'E2E', isSeeded: true },
  });
  const venue = await db.venue.create({
    data: {
      workspaceId: workspace.id,
      template: 'theatre500',
      name: 'Main hall',
    },
  });
  const shows = new ShowsService(db);
  const base = {
    workspaceId: workspace.id,
    venueId: venue.id,
    // 19:00 UTC, 30 days out.
    startsAt: new Date(
      Math.floor(Date.now() / DAY + 30) * DAY + 19 * 3_600_000,
    ),
    mode: 'real' as const,
    kind: 'onsale' as const,
  };
  const onsale = await shows.createShow({
    ...base,
    title: 'Evening show',
    onSaleAt: new Date(Date.now() - DAY),
  });
  // Its queue never admits anyone, so the queue view stays on screen for the axe scan.
  const upcoming = await shows.createShow({
    ...base,
    title: 'Next month',
    onSaleAt: new Date(Date.now() + DAY),
  });
  // The sale is open but the show is over: its queue answers 404 with show_ended.
  const ended = await shows.createShow({
    ...base,
    title: 'Last week',
    onSaleAt: new Date(Date.now() - 2 * DAY),
  });
  await db.show.update({
    where: { id: ended.id },
    data: { endedAt: new Date(Date.now() - 1000) },
  });
  // A race show is the bots' store; a human who opens its link must not get a buy flow.
  const race = await shows.createShow({
    ...base,
    title: 'Race store',
    onSaleAt: new Date(Date.now() - DAY),
    kind: 'race',
  });
  await db.$disconnect();
  console.log(
    JSON.stringify({
      onsale: onsale.id,
      upcoming: upcoming.id,
      race: race.id,
      ended: ended.id,
      redis: process.env.REDIS_URL,
    }),
  );
}

void main();
