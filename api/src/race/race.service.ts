import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  OnApplicationShutdown,
} from '@nestjs/common';
import type { Queue } from 'bullmq';
import Redis from 'ioredis';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { makeQueue, QUEUES } from '../queues';
import { REDIS } from '../redis';
import { DEFAULT_TIMINGS, ShowsService } from '../shows/shows.service';
import type { BotsData, Store } from './bots.job';
import { raceTimeScale } from './time-scale';

export const RACE_SLUG = 'race';
export const START_KEY = 'race:start';
export const CURRENT_KEY = 'race:current';
export const botsKey = (showId: string) => `race:bots:${showId}`;
const START_EVERY_MS = 60_000;
// A race that has not settled by now is reported done anyway, so a crashed worker or a
// stuck job cannot block the next race for good.
export const RACE_MAX_MS = 10 * 60_000;

type Current = {
  raceId: string;
  startedAt: string;
  naive: string;
  real: string;
};

export const VIEW_KEY = 'race:view';
const VIEW_TTL_MS = 1000;

export type Counters = {
  // Tickets issued; in the naive store a seat can carry more than one.
  sold: number;
  // Distinct seats with a ticket, so the two stores compare seat for seat.
  seats: number;
  oversold: number;
  chargedForLostSeat: number;
};

// Seat id and how many tickets it carries, for seats sold more than once.
export type Doubled = [string, number][];
// Seconds from the start in 5 s steps, then seats and tickets sold by the end of the step.
export type Timeline = [number, number, number][];

type StoreView = {
  showId: string;
  doubled: Doubled;
  timeline: Timeline;
} & Counters;
export type RaceView =
  | { state: 'idle' }
  | {
      state: 'running' | 'done';
      raceId: string;
      startedAt: string;
      stores: { naive: StoreView; real: StoreView };
    };

@Injectable()
export class RaceService implements OnApplicationShutdown {
  private queue?: Queue;

  constructor(
    private readonly prisma: PrismaService,
    private readonly shows: ShowsService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async start() {
    // Checked before the lock and without the counters: a refresh loop during a race lands
    // here, and the 409 must cost two Redis reads and a few index probes, nothing more.
    const cur = await this.currentRace();
    if (cur && (await this.running(cur))) {
      throw new ConflictException({ error: 'running' });
    }
    // The public page can start a race, so the lock is what stands between a refresh loop
    // and a VPS running thousands of bots back to back.
    const locked = await this.redis.set(
      START_KEY,
      '1',
      'PX',
      START_EVERY_MS,
      'NX',
    );
    if (!locked) {
      throw new HttpException(
        { error: 'too_soon' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const now = this.clock.now();
    const ws = await this.prisma.workspace.upsert({
      where: { slug: RACE_SLUG },
      update: {},
      create: { slug: RACE_SLUG, name: 'Race', isSeeded: false },
    });
    const venue =
      (await this.prisma.venue.findFirst({ where: { workspaceId: ws.id } })) ??
      (await this.prisma.venue.create({
        data: { workspaceId: ws.id, template: 'theatre500', name: 'Race hall' },
      }));
    await this.prisma.show.updateMany({
      where: { kind: 'race', endedAt: null },
      data: { endedAt: now },
    });

    const t = DEFAULT_TIMINGS.race;
    const scale = raceTimeScale();
    const make = (mode: Store) =>
      this.shows.createShow({
        workspaceId: ws.id,
        venueId: venue.id,
        title: mode === 'naive' ? 'naive store' : 'this store',
        startsAt: now,
        onSaleAt: now,
        mode,
        kind: 'race',
        timings: {
          holdMs: Math.round(t.holdMs * scale),
          payingMs: Math.round(t.payingMs * scale),
          extendMs: Math.round(t.extendMs * scale),
        },
      });
    const naive = await make('naive');
    const real = await make('real');

    const raceId = randomUUID();
    const next: Current = {
      raceId,
      startedAt: now.toISOString(),
      naive: naive.id,
      real: real.id,
    };
    await this.redis.set(CURRENT_KEY, JSON.stringify(next));
    // The board must show the new race on the next poll, not a cached view of the last.
    await this.redis.del(VIEW_KEY);
    const count = Number(process.env.RACE_BOTS || 2000);
    this.queue ??= makeQueue(QUEUES.bots);
    for (const [store, showId] of [
      ['naive', naive.id],
      ['real', real.id],
    ] as const) {
      // Set before the job exists, so the race reads as running from the first poll.
      await this.redis.set(botsKey(showId), count, 'PX', RACE_MAX_MS);
      const data: BotsData = { showId, store, count };
      await this.queue.add('bots', data, {
        removeOnComplete: true,
        removeOnFail: true,
      });
    }
    return { raceId, shows: { naive: naive.id, real: real.id } };
  }

  private async currentRace() {
    const raw = await this.redis.get(CURRENT_KEY);
    return raw ? (JSON.parse(raw) as Current) : null;
  }

  // Every viewer of the race page polls this, so one computation a second is shared.
  async current(): Promise<RaceView> {
    const cached = await this.redis.get(VIEW_KEY);
    if (cached) return JSON.parse(cached) as RaceView;
    const view = await this.compute();
    await this.redis.set(VIEW_KEY, JSON.stringify(view), 'PX', VIEW_TTL_MS);
    return view;
  }

  async compute(): Promise<RaceView> {
    const cur = await this.currentRace();
    if (!cur) return { state: 'idle' };
    const store = async (showId: string): Promise<StoreView> => ({
      showId,
      ...(await this.counters(showId)),
      doubled: await this.doubled(showId),
      timeline: await this.timeline(showId, cur.startedAt),
    });
    const [naive, real] = await Promise.all([
      store(cur.naive),
      store(cur.real),
    ]);
    return {
      state: (await this.running(cur)) ? 'running' : 'done',
      raceId: cur.raceId,
      startedAt: cur.startedAt,
      stores: { naive, real },
    };
  }

  // Read from the database, never from the bots' own tallies. Tickets for a show are naive
  // tickets or real ones; a show is only ever one mode, so the sum is that store's count.
  // Everything is scoped to the show first and joined grouped, so the cost follows this
  // race's rows, not every ticket kept from a week of races.
  async counters(showId: string): Promise<Counters> {
    const [row] = await this.prisma.$queryRaw<
      { sold: bigint; seats: bigint; charged: bigint }[]
    >`
      WITH t AS (
        SELECT n."seatId", n."chargeId", NULL::text AS "holdId"
        FROM "NaiveTicket" n WHERE n."showId" = ${showId}
        UNION ALL
        SELECT k."seatId", NULL::text, o."holdId"
        FROM "Order" o JOIN "Ticket" k ON k."orderId" = o.id
        WHERE o."showId" = ${showId}
      ),
      by_charge AS (
        SELECT "chargeId", count(*) AS n FROM t WHERE "chargeId" IS NOT NULL GROUP BY 1
      ),
      by_hold AS (
        SELECT "holdId", count(*) AS n FROM t WHERE "holdId" IS NOT NULL GROUP BY 1
      ),
      paid AS (
        SELECT i."chargeId", h.id AS "holdId", cardinality(h."seatIds") AS seats
        FROM "StubIntent" i JOIN "Hold" h ON h.id = i."holdId"
        WHERE i."showId" = ${showId} AND i.status = 'succeeded'
          -- Only once the webhook that writes the tickets has run. Before that, a paid seat
          -- without a ticket is in flight, not lost, and counting it made the number
          -- overshoot mid-race.
          AND EXISTS (
            SELECT 1 FROM "StripeEvent" e
            WHERE e."objectId" = i.id AND e.type = 'payment_intent.succeeded'
              AND e."processedAt" IS NOT NULL
          )
      )
      SELECT
        (SELECT count(*) FROM t) AS sold,
        (SELECT count(DISTINCT "seatId") FROM t) AS seats,
        (SELECT COALESCE(sum(p.seats - COALESCE(c.n, 0) - COALESCE(h.n, 0)), 0)
         FROM paid p
         LEFT JOIN by_charge c ON c."chargeId" = p."chargeId"
         LEFT JOIN by_hold h ON h."holdId" = p."holdId") AS charged`;
    return {
      sold: Number(row.sold),
      seats: Number(row.seats),
      oversold: Number(row.sold - row.seats),
      chargedForLostSeat: Number(row.charged),
    };
  }

  // Only the naive store can sell a seat twice; the real one has one ticket per seat by a
  // unique index, so this is empty there without a special case.
  async doubled(showId: string): Promise<Doubled> {
    const rows = await this.prisma.$queryRaw<{ seatId: string; n: bigint }[]>`
      SELECT "seatId", count(*) AS n FROM "NaiveTicket"
      WHERE "showId" = ${showId}
      GROUP BY 1 HAVING count(*) > 1 ORDER BY 1`;
    return rows.map((r) => [r.seatId, Number(r.n)]);
  }

  // Ticket times bucketed by 5 s from the start. A seat counts in the step its first ticket
  // landed in, so the seats line never runs above 500 while the tickets line can.
  async timeline(showId: string, startedAt: string): Promise<Timeline> {
    const start = new Date(startedAt);
    const rows = await this.prisma.$queryRaw<
      { s: number; seats: bigint; tickets: bigint }[]
    >`
      WITH t AS (
        SELECT n."seatId", n."createdAt" FROM "NaiveTicket" n WHERE n."showId" = ${showId}
        UNION ALL
        SELECT k."seatId", k."createdAt"
        FROM "Order" o JOIN "Ticket" k ON k."orderId" = o.id
        WHERE o."showId" = ${showId}
      ),
      tb AS (
        SELECT (floor(extract(epoch FROM "createdAt" - ${start}) / 5) * 5)::int AS s,
               count(*) AS n
        FROM t GROUP BY 1
      ),
      sb AS (
        SELECT (floor(extract(epoch FROM first - ${start}) / 5) * 5)::int AS s,
               count(*) AS n
        FROM (SELECT min("createdAt") AS first FROM t GROUP BY "seatId") f GROUP BY 1
      )
      SELECT tb.s,
             sum(COALESCE(sb.n, 0)) OVER w AS seats,
             sum(tb.n) OVER w AS tickets
      FROM tb LEFT JOIN sb USING (s)
      WINDOW w AS (ORDER BY tb.s)
      ORDER BY tb.s`;
    return rows.map((r) => [r.s, Number(r.seats), Number(r.tickets)]);
  }

  // Running until the bots are home and the money has stopped moving: bots exit right
  // after authorizing, but a slow bank screen can still turn into a lost-seat charge for
  // a while after, and the counters must be final when the page says done.
  private async running(cur: Current) {
    if (this.clock.now().getTime() - Date.parse(cur.startedAt) > RACE_MAX_MS) {
      return false;
    }
    const bots = await this.redis.mget(botsKey(cur.naive), botsKey(cur.real));
    if (bots.some((n) => Number(n) > 0)) return true;
    const ids = [cur.naive, cur.real];
    const [{ busy }] = await this.prisma.$queryRaw<{ busy: boolean }[]>`
      SELECT
        EXISTS (SELECT 1 FROM "Seat" WHERE "showId" = ANY(${ids})
                AND status IN ('held', 'paying'))
        OR EXISTS (SELECT 1 FROM "StubIntent" WHERE "showId" = ANY(${ids})
                AND (status IN ('processing', 'requires_capture') OR "pendingEvent" IS NOT NULL))
        OR EXISTS (SELECT 1 FROM "StubIntent" i JOIN "StripeEvent" e ON e."objectId" = i.id
                WHERE i."showId" = ANY(${ids}) AND e."processedAt" IS NULL)
        OR EXISTS (SELECT 1 FROM "Order" WHERE "showId" = ANY(${ids})
                AND payment = 'authorized') AS busy`;
    return busy;
  }

  async onApplicationShutdown() {
    await this.queue?.close();
  }
}
