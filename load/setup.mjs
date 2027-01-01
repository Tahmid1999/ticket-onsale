// node load/setup.mjs [--i-mean-it]                 creates the show and prints its id
// node load/setup.mjs --clean <showId> [--i-mean-it]
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const PREFIX = 'load-test-';
const DAY = 86_400_000;
const MIN = 60_000;
const LOCAL = ['localhost', '127.0.0.1', '[::1]'];

export function assertSafeDatabase(url, iMeanIt) {
  const host = new URL(url).hostname;
  if (!iMeanIt && !LOCAL.includes(host)) {
    throw new Error(`the database is on ${host}, not this machine; pass --i-mean-it if that is right`);
  }
}

// The API's own packages, so this runs both from the repo and inside the API image.
const fromApi = createRequire(new URL('../api/package.json', import.meta.url));

export function openDb(url) {
  const { PrismaClient } = fromApi('@prisma/client');
  return new PrismaClient({ datasourceUrl: url });
}

// The same layout as theatre500 in the API, which is TypeScript and not importable here.
export function theatreSeats() {
  const seats = [];
  for (const [section, perRow, door] of [['L', 15, 1], ['C', 20, 2], ['R', 15, 3]]) {
    [...'ABCDEFGHIJ'].forEach((row, r) => {
      const front = r < 5;
      const priceCents = section === 'C' ? (front ? 5800 : 4200) : front ? 4200 : 2900;
      for (let number = 1; number <= perRow; number++) {
        const label = `${section}-${r + 1}-${String(number).padStart(2, '0')}`;
        seats.push({ section, row, number, label, door, priceCents });
      }
    });
  }
  return seats;
}

// One workspace per run: the hourly purge closes sales on visitor workspaces a day old.
function create(db) {
  const now = new Date();
  return db.$transaction(async (tx) => {
    const slug = PREFIX + now.getTime().toString(36);
    const ws = await tx.workspace.create({ data: { slug, name: 'Load test', isSeeded: false } });
    const venue = await tx.venue.create({
      data: { workspaceId: ws.id, template: 'theatre500', name: 'Load test hall' },
    });
    const show = await tx.show.create({
      data: {
        workspaceId: ws.id,
        venueId: venue.id,
        title: 'Load test',
        startsAt: new Date(now.getTime() + 7 * DAY),
        onSaleAt: now,
        mode: 'real',
        kind: 'onsale',
        admitPerSecond: 50,
        holdMs: 8 * MIN,
        payingMs: 5 * MIN,
        extendMs: 2 * MIN,
      },
    });
    await tx.seat.createMany({ data: theatreSeats().map((s) => ({ ...s, showId: show.id })) });
    return show.id;
  });
}

function clean(db, showId) {
  return db.$transaction(
    async (tx) => {
      const show = await tx.show.findUniqueOrThrow({
        where: { id: showId },
        include: { workspace: true },
      });
      if (!show.workspace.slug.startsWith(PREFIX)) {
        throw new Error('that show was not made by this script');
      }
      const where = { showId };
      const intents = await tx.stubIntent.findMany({ where, select: { id: true } });
      // Most guests never get a seat, so only the address they share with those who did ties
      // them to this run. A race's bots come from the worker's address and are left alone.
      const addresses = await tx.fan.findMany({
        where: { isBot: true, holds: { some: where } },
        select: { ipHash: true },
        distinct: ['ipHash'],
      });
      const txns = await tx.ledgerEntry.findMany({
        where: { workspaceId: show.workspaceId },
        select: { txnId: true },
      });
      await tx.ledgerEntry.deleteMany({ where: { txnId: { in: txns.map((t) => t.txnId) } } });
      await tx.ticket.deleteMany({ where: { order: where } });
      await tx.orderLine.deleteMany({ where: { order: where } });
      await tx.order.deleteMany({ where });
      await tx.stripeEvent.deleteMany({ where: { objectId: { in: intents.map((i) => i.id) } } });
      await tx.stubIntent.deleteMany({ where });
      await tx.hold.deleteMany({ where });
      await tx.seat.deleteMany({ where });
      await tx.show.delete({ where: { id: showId } });
      await tx.venue.delete({ where: { id: show.venueId } });
      await tx.workspace.delete({ where: { id: show.workspaceId } });
      await tx.fan.deleteMany({
        where: {
          ipHash: { in: addresses.map((f) => f.ipHash) },
          createdAt: { gte: show.onSaleAt },
          isBot: true,
          holds: { none: {} },
          orders: { none: {} },
          naiveTickets: { none: {} },
        },
      });
    },
    { timeout: 120_000 },
  );
}

// The names are those in the API's queue/keys.ts, seats/seat-events.ts and live/diff.job.ts.
async function forget(redis, showId) {
  const keys = ['q', 'qhb', 'admitted', 'diff', 'diffat', 'diffv'];
  await redis.del(keys.map((k) => `${k}:${showId}`));
  await redis.srem('diff:shows', showId);
}

function envUrl(name, iMeanIt) {
  const url = process.env[name];
  if (!url) throw new Error(`${name} is not set`);
  assertSafeDatabase(url, iMeanIt);
  return url;
}

async function main(args) {
  const iMeanIt = args.includes('--i-mean-it');
  const at = args.indexOf('--clean');
  const target = at < 0 ? null : args[at + 1];
  if (at >= 0 && !target) throw new Error('--clean needs the show id');
  const db = openDb(envUrl('DATABASE_URL', iMeanIt));
  const redis = target && new (fromApi('ioredis'))(envUrl('REDIS_URL', iMeanIt));
  try {
    if (target) {
      // Database first: a seat change committed after the keys went would bring them back.
      await clean(db, target);
      await forget(redis, target);
    } else {
      console.log(await create(db));
    }
  } finally {
    await db.$disconnect();
    redis?.disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
