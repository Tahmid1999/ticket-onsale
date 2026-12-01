import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { PrismaClient, type ShowKind, type ShowMode } from '@prisma/client';
import Redis from 'ioredis';
import Stripe from 'stripe';
import { FixedClock } from '../src/clock';
import { StubProvider } from '../src/pay/stub.provider';
import { StubTickerJob } from '../src/pay/stub-ticker.job';
import { AdmissionService } from '../src/queue/admission.service';
import { HOOD_CHANNEL, type HoodEvent } from '../src/seats/hood-bus';
import { ShowsService } from '../src/shows/shows.service';
import { bootApi, bootWorker, flushRedis, resetDb } from './helpers';

const PORT = 4130;
const API = `http://127.0.0.1:${PORT}`;

export type Fan = { id: string; displayName: string; cookie: string };
export type Held = { body: string; sig: string };

// One API on a real port (the stub ticker posts webhooks to it) and one worker context,
// sharing a FixedClock. BullMQ workers are only started where a test asks for them.
export class PayWorld {
  readonly clock = new FixedClock();
  readonly db = new PrismaClient();
  readonly redis = new Redis(process.env.REDIS_URL!);
  api!: INestApplication;
  worker!: TestingModule;
  hood: HoodEvent[] = [];
  // Webhooks the ticker posted while the recorder was in front of the API.
  held: Held[] = [];
  private workspaceId!: string;
  private venueId!: string;
  private sub = new Redis(process.env.REDIS_URL!);
  private recorder?: Server;
  private n = 0;

  async start() {
    process.env.PAY_PROVIDER_FOR_HUMANS = 'stub';
    delete process.env.STRIPE_WEBHOOK_SECRET;
    process.env.STUB_WEBHOOK_SECRET ||= 'whsec_e2e_only';
    this.toApi();
    await resetDb();
    await flushRedis();
    this.api = await bootApi({ clock: this.clock, port: PORT });
    this.worker = await bootWorker(this.clock);
    this.sub.on('message', (_c, m) =>
      this.hood.push(JSON.parse(m) as HoodEvent),
    );
    await this.sub.subscribe(HOOD_CHANNEL);
    this.workspaceId = (
      await this.db.workspace.create({
        data: { slug: 'w', name: 'W', isSeeded: true },
      })
    ).id;
    this.venueId = (
      await this.db.venue.create({
        data: {
          workspaceId: this.workspaceId,
          template: 'theatre500',
          name: 'Hall',
        },
      })
    ).id;
  }

  async stop() {
    await this.worker.close();
    await this.api.close();
    await new Promise((r) => (this.recorder ? this.recorder.close(r) : r(0)));
    await this.sub.quit();
    await this.redis.quit();
    await this.db.$disconnect();
  }

  toApi() {
    process.env.WEBHOOK_URL = `${API}/stripe/webhook`;
  }

  // Points the ticker at a local server that keeps each webhook, so a test can deliver
  // them later, twice, or in another order.
  async toRecorder() {
    if (!this.recorder) {
      this.recorder = createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          this.held.push({
            body: Buffer.concat(chunks).toString(),
            sig: String(req.headers['stripe-signature']),
          });
          res.end();
        });
      });
      await new Promise<void>((r) => this.recorder!.listen(0, '127.0.0.1', r));
    }
    const { port } = this.recorder.address() as { port: number };
    process.env.WEBHOOK_URL = `http://127.0.0.1:${port}/hook`;
  }

  // Earlier tests can leave an event pending in the stub, so pick this intent's own.
  heldFor(pi: string) {
    return this.held.filter(
      (h) =>
        (JSON.parse(h.body) as { data: { object: { id: string } } }).data.object
          .id === pi,
    );
  }

  get<T>(type: new (...a: never[]) => T): T {
    return this.worker.get(type);
  }

  async show(
    mode: ShowMode = 'real',
    o: { kind?: ShowKind; startsAt?: Date } = {},
  ) {
    const show = await this.api.get(ShowsService).createShow({
      workspaceId: this.workspaceId,
      venueId: this.venueId,
      title: 'Evening',
      startsAt: o.startsAt ?? new Date('2026-12-20T19:00:00Z'),
      onSaleAt: new Date('2026-12-01T10:00:00Z'),
      mode,
      kind: o.kind ?? 'onsale',
    });
    const seats = await this.db.seat.findMany({
      where: { showId: show.id },
      orderBy: { label: 'asc' },
    });
    return {
      show,
      seats,
      byLabel: (l: string) => seats.find((s) => s.label === l)!,
    };
  }

  // Race shows refuse humans, so tests that hold there pass isBot.
  async fan(isBot = false): Promise<Fan> {
    const f = await this.db.fan.create({
      data: {
        displayName: `Guest ${3000 + this.n++}`,
        ipHash: 'x',
        isBot,
      },
    });
    const sig = createHmac('sha256', process.env.COOKIE_SECRET!)
      .update(f.id)
      .digest('base64')
      .replace(/=+$/, '');
    return {
      id: f.id,
      displayName: f.displayName,
      cookie: `to_fan=${encodeURIComponent(`s:${f.id}.${sig}`)}`,
    };
  }

  call(
    method: string,
    path: string,
    f?: Fan,
    headers: Record<string, string> = {},
    body?: unknown,
  ) {
    return fetch(`${API}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(f && { cookie: f.cookie }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async take(f: Fan, showId: string, seatIds: string[]) {
    const pass = this.api.get(AdmissionService).sign(f.id, showId);
    const res = await this.call(
      'POST',
      `/shows/${showId}/holds`,
      f,
      { 'x-admission': pass },
      { seatIds },
    );
    if (res.status !== 201) throw new Error(`take ${res.status}`);
    return ((await res.json()) as { holdId: string }).holdId;
  }

  async pay(f: Fan, holdId: string) {
    const res = await this.call('POST', `/holds/${holdId}/pay`, f);
    return {
      status: res.status,
      body: (await res.json()) as Record<string, unknown>,
    };
  }

  async intentOf(holdId: string) {
    return (await this.db.hold.findUniqueOrThrow({ where: { id: holdId } }))
      .paymentIntentId!;
  }

  // The fan finishes the card form; the stub reports processing until the clock passes the delay.
  async authorize(holdId: string, delayMs = 1000) {
    const pi = await this.intentOf(holdId);
    await this.get(StubProvider).stubAuthorize(pi, {
      delayMs,
      outcome: 'authorize',
    });
    this.clock.advance(delayMs);
    return pi;
  }

  tick() {
    return this.get(StubTickerJob).tick();
  }

  send(
    body: string,
    sig = Stripe.webhooks.generateTestHeaderString({
      payload: body,
      secret: process.env.STUB_WEBHOOK_SECRET!,
    }),
  ) {
    return fetch(`${API}/stripe/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': sig },
      body,
    });
  }

  async ledger() {
    const rows = await this.db.ledgerEntry.findMany();
    const txns = new Map<string, number>();
    for (const r of rows)
      txns.set(r.txnId, (txns.get(r.txnId) ?? 0) + r.amountCents);
    return { rows, txns, sum: rows.reduce((n, r) => n + r.amountCents, 0) };
  }

  // Every transaction sums to zero on its own, not just in total.
  async expectBalanced() {
    const { txns } = await this.ledger();
    for (const sum of txns.values()) expect(sum).toBe(0);
  }

  async until<T>(fn: () => Promise<T>, ms = 8000): Promise<NonNullable<T>> {
    const end = Date.now() + ms;
    for (;;) {
      const v = await fn();
      if (v) return v;
      if (Date.now() > end) throw new Error('timed out waiting');
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  async settleHood() {
    await new Promise((r) => setTimeout(r, 100));
    return this.hood;
  }
}
