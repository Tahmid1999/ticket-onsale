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
import { botsKey } from './race.service';

export type Store = 'naive' | 'real';
export type BotsData = { showId: string; store: Store; count: number };
type Outcome = 'paid' | 'sold_out' | 'gave_up' | 'failed';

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

type Seat = [string, string, string, number, number];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class BotFailed extends Error {}

// One bot is one browser: its own cookie, the public API, the same calls a fan's page makes.
class Bot {
  private cookie = '';

  constructor(
    private readonly pool: Pool,
    private readonly showId: string,
    private readonly store: Store,
  ) {}

  private async call<T>(
    method: 'GET' | 'POST',
    path: string,
    headers: Record<string, string> = {},
    body?: unknown,
  ) {
    const res = await this.pool.request({
      path,
      method,
      headers: {
        'content-type': 'application/json',
        ...(this.cookie && { cookie: this.cookie }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers['set-cookie'];
    const first = Array.isArray(set) ? set[0] : set;
    if (first) this.cookie = first.split(';')[0];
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
      const me = await this.ok<{ state: string; pass?: string }>(
        'GET',
        `/queue/${show}/me`,
      );
      if (me.state === 'admitted') pass = me.pass;
      else await sleep(800 + Math.random() * 400);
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

  run(data: BotsData) {
    return this.swarm(data, () => this.redis.decr(botsKey(data.showId)));
  }

  // The seed sends bots the same way without a race counter; `home` runs as each bot ends.
  async swarm(
    { showId, store, count }: BotsData,
    home: () => Promise<unknown>,
  ) {
    const pool = new Pool(
      process.env.PUBLIC_API_URL || 'http://localhost:4130',
      {
        connections: CONNECTIONS,
      },
    );
    const tally: Record<Outcome, number> = {
      paid: 0,
      sold_out: 0,
      gave_up: 0,
      failed: 0,
    };
    try {
      await Promise.all(
        Array.from({ length: count }, async () => {
          try {
            tally[await new Bot(pool, showId, store).run()]++;
          } catch {
            // One bot's error ends that bot only; the race goes on without it.
            tally.failed++;
          } finally {
            await home();
          }
        }),
      );
    } finally {
      await pool.close();
    }
    if (tally.failed) this.log.warn(`${store} bots: ${JSON.stringify(tally)}`);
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

  async onApplicationShutdown() {
    await this.worker?.close();
  }
}
