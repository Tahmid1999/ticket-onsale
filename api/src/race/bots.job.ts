import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
} from '@nestjs/common';
import type { Job, Worker } from 'bullmq';
import Redis from 'ioredis';
import { Pool } from 'undici';
import { makeWorker, QUEUES } from '../queues';
import { REDIS } from '../redis';
import { botsKey, RACE_MAX_MS } from './race.service';

export type Store = 'naive' | 'real';
export type BotsData = { showId: string; store: Store; count: number };
type Outcome =
  'paid' | 'sold_out' | 'gave_up' | 'turned_away' | 'timed_out' | 'failed';

const ROUTES: Record<
  Store,
  { hold: (show: string) => string; pay: (hold: string) => string }
> = {
  naive: {
    hold: (s) => `/naive/shows/${s}/holds`,
    pay: (h) => `/naive/holds/${h}/pay`,
  },
  real: { hold: (s) => `/shows/${s}/holds`, pay: (h) => `/holds/${h}/pay` },
};

const HOLD_RETRIES = 3;
// Every fan wants the front of the stalls, so bots pick from the best seats still free.
// Uniform picks over 500 seats would hardly ever collide, and the race is about collisions.
const BEST_OF = 30;
// Sockets per store; the bots share them, so 2,000 loops do not mean 2,000 connections.
const CONNECTIONS = 64;
// 2,000 bots a store polling every second would be 4k requests a second on a 2 vCPU box
// before a single hold. A fan's page waits longer the further back it is, and so do bots.
const MIN_POLL_MS = 2000;

type Seat = [string, string, string, number, number];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class BotFailed extends Error {}
class TimedOut extends Error {}

// One bot is one browser: its own cookies, the public API, the same calls a fan's page makes.
class Bot {
  // Keyed by name, since behind Caddy an answer can carry the load balancer's `lb` cookie
  // as well as (or instead of) the fan cookie, and both must go back on every call.
  private readonly jar = new Map<string, string>();

  constructor(
    private readonly pool: Pool,
    private readonly showId: string,
    private readonly store: Store,
    private readonly deadline: number,
  ) {}

  private async call<T>(
    method: 'GET' | 'POST',
    path: string,
    headers: Record<string, string> = {},
    body?: unknown,
  ) {
    const left = this.deadline - Date.now();
    if (left <= 0) throw new TimedOut();
    const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await this.pool
      .request({
        path,
        method,
        headers: {
          'content-type': 'application/json',
          ...(cookie && { cookie }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(left),
      })
      .catch((e: unknown) => {
        throw Date.now() >= this.deadline ? new TimedOut() : e;
      });
    for (const c of [res.headers['set-cookie'] ?? []].flat()) {
      const pair = c.split(';')[0];
      const at = pair.indexOf('=');
      this.jar.set(pair.slice(0, at), pair.slice(at + 1));
    }
    const text = await res.body.text();
    return {
      status: res.statusCode,
      body: (text ? JSON.parse(text) : {}) as T,
    };
  }

  private async ok<T>(
    method: 'GET' | 'POST',
    path: string,
    headers?: Record<string, string>,
    body?: unknown,
  ) {
    const res = await this.call<T>(method, path, headers, body);
    if (res.status >= 300) throw new BotFailed(`${path} ${res.status}`);
    return res.body;
  }

  async run(): Promise<Outcome> {
    const bot = { 'x-bot-key': process.env.BOT_KEY ?? '' };
    const show = this.showId;
    await this.ok('POST', '/fans/me', bot);
    await this.ok('POST', `/queue/${show}/join`);
    let pass: string | undefined;
    while (!pass) {
      const me = await this.call<{
        state: string;
        pass?: string;
        etaSec?: number;
      }>('GET', `/queue/${show}/me`);
      // The show ended or the place lapsed; polling on would never be answered.
      if (me.status === 404) return 'turned_away';
      if (me.status >= 300) throw new BotFailed(`queue ${me.status}`);
      if (me.body.state === 'admitted') pass = me.body.pass;
      else {
        const wait =
          Math.max(MIN_POLL_MS, (me.body.etaSec ?? 0) * 500) *
          (1 + Math.random() * 0.25);
        if (Date.now() + wait >= this.deadline) throw new TimedOut();
        await sleep(wait);
      }
    }

    let holdId: string | undefined;
    for (let i = 0; i <= HOLD_RETRIES && !holdId; i++) {
      const map = await this.ok<{ seats: Seat[] }>(
        'GET',
        `/shows/${show}/seats`,
      );
      const free = map.seats.filter((s) => s[2] === 'free');
      if (!free.length) return 'sold_out';
      const res = await this.call<{ holdId?: string; error?: string }>(
        'POST',
        ROUTES[this.store].hold(show),
        { 'x-admission': pass },
        { seatIds: pick(free) },
      );
      if (res.status === 201) holdId = res.body.holdId;
      else if (res.status !== 409 || res.body.error !== 'taken') {
        throw new BotFailed(`hold ${res.status}`);
      }
    }
    if (!holdId) return 'gave_up';

    const { clientSecret } = await this.ok<{ clientSecret: string }>(
      'POST',
      ROUTES[this.store].pay(holdId),
    );
    // A stub client secret is `<intent id>_secret_stub`, the same shape as Stripe's.
    const intent = clientSecret.split('_secret_')[0];
    await this.ok('POST', `/stub/intents/${intent}/authorize`, bot);
    return 'paid';
  }
}

// A BotFailed message is `<path> <status>`; the hold, intent and show ids vary per bot.
function reason(e: unknown) {
  if (e instanceof TimedOut) return 'timed out';
  if (e instanceof BotFailed)
    return e.message.replace(/\/[a-z0-9_]{12,}/g, '/:id');
  const code = (e as { code?: string }).code;
  return `${(e as Error)?.name ?? 'error'}${code ? ` ${code}` : ''}`;
}

// Seat rows come ordered by section, row and number; best means dearest, then nearest the
// stage, then nearest the middle of the row.
function pick(free: Seat[]) {
  // Label C-4-07: section, row number, seat.
  const rank = (s: Seat) => {
    const [, row, n] = s[1].split('-').map(Number);
    return row * 100 + Math.abs(n - 10);
  };
  const best = [...free]
    .sort((a, b) => b[3] - a[3] || rank(a) - rank(b))
    .slice(0, BEST_OF);
  const want = 1 + Math.floor(Math.random() * 4);
  const out: string[] = [];
  while (out.length < Math.min(want, best.length)) {
    const s = best[Math.floor(Math.random() * best.length)][0];
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

@Injectable()
export class BotsJob {
  private readonly log = new Logger(BotsJob.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  // No bot outlives the race: past RACE_MAX_MS the board reports done regardless.
  run(data: BotsData) {
    return this.swarm(data, Date.now() + RACE_MAX_MS, () =>
      this.redis.decr(botsKey(data.showId)),
    );
  }

  // The seed sends bots the same way without a race counter; `home` runs as each bot ends.
  // Every bot stops at `deadline` wherever it is, so a worker that never admits anyone (or
  // is down) cannot keep a job slot forever.
  async swarm(
    { showId, store, count }: BotsData,
    deadline: number,
    home: () => Promise<unknown>,
  ) {
    const pool = new Pool(
      // 127.0.0.1, not localhost: Node 22 on Windows can try ::1 first while Nest listens on IPv4.
      process.env.PUBLIC_API_URL || 'http://127.0.0.1:4130',
      {
        connections: CONNECTIONS,
      },
    );
    const tally: Record<Outcome, number> = {
      paid: 0,
      sold_out: 0,
      gave_up: 0,
      turned_away: 0,
      timed_out: 0,
      failed: 0,
    };
    // Why bots ended, counted by reason: ids are masked so it stays a handful of lines.
    const reasons: Record<string, number> = {};
    try {
      await Promise.all(
        Array.from({ length: count }, async () => {
          try {
            tally[await new Bot(pool, showId, store, deadline).run()]++;
          } catch (e) {
            // One bot's error ends that bot only; the race goes on without it.
            tally[e instanceof TimedOut ? 'timed_out' : 'failed']++;
            const why = reason(e);
            reasons[why] = (reasons[why] ?? 0) + 1;
          } finally {
            await home();
          }
        }),
      );
    } finally {
      await pool.close();
    }
    if (tally.failed || tally.timed_out)
      this.log.warn(
        `${store} bots: ${JSON.stringify(tally)} reasons: ${JSON.stringify(reasons)}`,
      );
    return tally;
  }
}

@Injectable()
export class BotsWorker implements OnApplicationShutdown {
  private worker?: Worker;

  constructor(private readonly job: BotsJob) {}

  // Two at once: the naive and the real store race side by side.
  start() {
    this.worker = makeWorker(
      QUEUES.bots,
      (j: Job<BotsData>) => this.job.run(j.data),
      { concurrency: 2 },
    );
  }

  // A race runs for up to ten minutes, so this one is cut off: it ends when Redis closes.
  async onApplicationShutdown() {
    await this.worker?.close();
  }
}
