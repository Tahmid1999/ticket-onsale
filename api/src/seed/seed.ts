import 'dotenv/config';
import { Inject, Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Show, Workspace } from '@prisma/client';
import Stripe from 'stripe';
import { AuditService } from '../audit/audit.service';
import { CLOCK, SystemClock, type Clock } from '../clock';
import { connectConfigured, ConnectService } from '../connect/connect.service';
import { reconSince } from '../env';
import { LedgerService } from '../ledger/ledger.service';
import { PayoutsService } from '../money/payouts.service';
import { RefundsService } from '../money/refunds.service';
import { FinishService } from '../pay/finish.service';
import { PayQueues } from '../pay/pay-queues';
import { PaymentProviders } from '../pay/payment-providers.service';
import { StubProvider } from '../pay/stub.provider';
import { RNG } from '../queue/queue.service';
import { BotsJob } from '../race/bots.job';
import { ReconService } from '../recon/recon.service';
import { StripeLister } from '../recon/stripe-lister';
import { AppRedis, REDIS } from '../redis';
import { PrismaService } from '../prisma.service';
import { HoodBus } from '../seats/hood-bus';
import { SeatEvents } from '../seats/seat-events';
import { ShowsService } from '../shows/shows.service';
import { TicketsService } from '../tickets/tickets.service';
import { DemoSales, seedTarget, SLACK, WEEK_MS } from './demo-sales';
import { ACTS, PAST_ACT, PROMOTER, VENUE } from './names';

export type SeedState = 'fresh' | 'resumed' | 'complete';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const CARD_ORDERS = 4;
const SEED_ACTOR = { actor: 'seed', role: 'system' };
const WAIT_MS = 120_000;
const ACTIVE_WAIT_MS = 180_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(what: string, ms: number, fn: () => Promise<T | null>) {
  const end = Date.now() + ms;
  for (;;) {
    const out = await fn();
    if (out !== null) return out;
    if (Date.now() > end) throw new Error(`seed gave up waiting for ${what}`);
    await sleep(1000);
  }
}

@Injectable()
export class Seeder {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shows: ShowsService,
    private readonly sales: DemoSales,
    private readonly events: SeatEvents,
    private readonly providers: PaymentProviders,
    private readonly stub: StubProvider,
    private readonly finisher: FinishService,
    private readonly refunds: RefundsService,
    private readonly payouts: PayoutsService,
    private readonly recon: ReconService,
    private readonly connect: ConnectService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // A rerun must tell three states apart. A first run that lost the API halfway leaves a
  // workspace and a show below target; calling that "already seeded" would hide a
  // half-sold demo, so it finishes the selling instead. Every step checks what is already
  // there, so a second run adds nothing.
  async run(): Promise<{ state: SeedState; sold: number }> {
    let ws = await this.prisma.workspace.findFirst({
      where: { isSeeded: true },
    });
    // Anything else in the database is not ours to add sales to.
    if (!ws && (await this.prisma.workspace.count())) refuse();
    const fresh = !ws;
    if (!ws) ws = await this.create();
    const show = await this.prisma.show.findFirst({
      where: {
        workspaceId: ws.id,
        kind: 'onsale',
        mode: 'real',
        endedAt: null,
        title: { not: PAST_ACT },
      },
      orderBy: { startsAt: 'desc' },
    });
    if (!show) refuse();
    const before = await this.prisma.seat.count({
      where: { showId: show.id, status: 'sold' },
    });
    const sold = await this.sales.sell(show.id);
    await this.pastShow(ws, show.venueId);
    if (fresh) return { state: 'fresh', sold };
    const complete = before >= seedTarget() - SLACK;
    return { state: complete ? 'complete' : 'resumed', sold };
  }

  private async create() {
    const now = this.clock.now();
    const ws = await this.prisma.workspace.create({
      data: { slug: 'tannhoff-live', name: PROMOTER, isSeeded: true },
    });
    const venue = await this.prisma.venue.create({
      data: { workspaceId: ws.id, template: 'theatre500', name: VENUE },
    });
    await this.shows.createShow({
      workspaceId: ws.id,
      venueId: venue.id,
      title: ACTS[0],
      startsAt: new Date(now.getTime() + WEEK_MS),
      // On sale from the first second, so the buy link works as soon as the seed ends.
      onSaleAt: now,
      mode: 'real',
      kind: 'onsale',
    });
    return ws;
  }

  // A show that already happened, so the money pages have a refund, payouts and a clean
  // recon run on the first visit. It is sold while still upcoming, since the API sells
  // nothing for a show that has started, and moved into the past once every order settled.
  private async pastShow(ws: Workspace, venueId: string) {
    const real = connectConfigured();
    if (real) await this.activeAccount(ws.id);
    let show = await this.prisma.show.findFirst({
      where: { workspaceId: ws.id, title: PAST_ACT },
    });
    if (!show) {
      const now = this.clock.now();
      show = await this.shows.createShow({
        workspaceId: ws.id,
        venueId,
        title: PAST_ACT,
        startsAt: new Date(now.getTime() + DAY_MS),
        onSaleAt: now,
        mode: 'real',
        kind: 'onsale',
      });
    }
    const showId = show.id;
    const holdIds = [...Array(CARD_ORDERS).keys()].map(
      (i) => `seed-card-${i}-${showId}`,
    );
    if (!show.endedAt) {
      await this.sales.sell(show.id);
      for (const id of holdIds) await this.cardOrder(show, id, real);
      const now = this.clock.now();
      const startsAt = new Date(now.getTime() - DAY_MS);
      show = await this.prisma.show.update({
        where: { id: show.id },
        data: {
          startsAt,
          onSaleAt: new Date(startsAt.getTime() - WEEK_MS),
          endedAt: now,
        },
      });
    }
    await this.refundOne(holdIds[0]);
    // Set only after the refund, or the payout job could pay that order out first.
    if (!show.payoutAt) {
      await this.prisma.show.update({
        where: { id: show.id },
        data: { payoutAt: new Date(show.startsAt.getTime() + 3 * HOUR_MS) },
      });
    }
    await this.payAll(show.id);
    if (!(await this.prisma.reconRun.count({ where: { ok: true } }))) {
      // Without RECON_SINCE the seed's own workspace is the floor: nothing older is ours.
      await this.recon.run('nightly', reconSince() ?? ws.createdAt);
    }
  }

  private async activeAccount(workspaceId: string) {
    await this.connect.create(workspaceId);
    await until(
      'the connected account to turn active',
      ACTIVE_WAIT_MS,
      async () =>
        (await this.connect.refresh(workspaceId)) === 'active' ? true : null,
    );
  }

  // One human buying two seats with a card: the hold goes through the same states the pay
  // endpoint moves it through, and the worker captures it.
  private async cardOrder(show: Show, holdId: string, real: boolean) {
    let hold = await this.prisma.hold.findUnique({ where: { id: holdId } });
    if (!hold) {
      const now = this.clock.now();
      const until30 = new Date(now.getTime() + 30 * 60_000);
      hold = await this.events.run(async (tx, mark) => {
        const seats = await tx.seat.findMany({
          where: { showId: show.id, status: 'free' },
          orderBy: { label: 'asc' },
          take: 2,
        });
        const seatIds = seats.map((s) => s.id);
        const fan = await tx.fan.create({
          data: {
            displayName: `Guest ${1000 + Math.floor(Math.random() * 9000)}`,
            ipHash: 'seed',
            isBot: false,
          },
        });
        const h = await tx.hold.create({
          data: {
            id: holdId,
            showId: show.id,
            fanId: fan.id,
            seatIds,
            provider: real ? 'stripe' : 'stub',
            status: 'held',
          },
        });
        await tx.seat.updateMany({
          where: { id: { in: seatIds }, status: 'free' },
          data: { status: 'held', holdId, heldUntil: until30 },
        });
        await mark(show.id, seatIds);
        return h;
      });
    }
    const provider = this.providers.providerFor(hold.provider);
    if (hold.status === 'held') {
      const seats = await this.prisma.seat.findMany({ where: { holdId } });
      const intent = await provider.createIntent({
        amountCents: seats.reduce((n, s) => n + s.priceCents, 0),
        captureMethod: 'manual',
        holdId,
        workspaceId: show.workspaceId,
        idempotencyKey: `pi:hold:${holdId}`,
      });
      const payingUntil = new Date(this.clock.now().getTime() + 30 * 60_000);
      await this.events.run(async (tx, mark) => {
        await tx.hold.updateMany({
          where: { id: holdId, status: 'held' },
          data: { status: 'paying', paymentIntentId: intent.id },
        });
        await tx.seat.updateMany({
          where: { holdId, status: 'held' },
          data: { status: 'paying', payingUntil },
        });
        await mark(show.id, hold!.seatIds);
      });
      hold = await this.prisma.hold.findUniqueOrThrow({
        where: { id: holdId },
      });
    }
    const pi = hold.paymentIntentId!;
    if ((await provider.retrieve(pi)).status === 'requires_payment_method') {
      if (hold.provider === 'stub') {
        await this.stub.stubAuthorize(pi, { delayMs: 0, outcome: 'authorize' });
      } else {
        await this.cardClient().paymentIntents.confirm(
          pi,
          { payment_method: 'pm_card_visa' },
          { idempotencyKey: `confirm:hold:${holdId}` },
        );
      }
    }
    await until(`order of hold ${holdId}`, WAIT_MS, async () => {
      const order = await this.prisma.order.findUnique({ where: { holdId } });
      if (order?.payment === 'captured') return order;
      // The webhook does this too; asking here does not wait on its delivery.
      if (!order) await this.finisher.finish(holdId);
      return null;
    });
  }

  private card?: Stripe;
  private cardClient() {
    return (this.card ??= new Stripe(process.env.STRIPE_SECRET_KEY!, {
      apiVersion: '2026-11-18.endive',
    }));
  }

  // The same claim the refund endpoint makes, then the send the repair job uses.
  private async refundOne(holdId: string) {
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { holdId },
    });
    if (order.refundState === 'done') return;
    if (order.refundState === 'none') {
      await this.prisma.order.updateMany({
        where: { id: order.id, refundState: 'none', payoutState: 'none' },
        data: { refundState: 'sending', refundedAt: this.clock.now() },
      });
    }
    if ((await this.refunds.send(order.id, SEED_ACTOR)) !== 'done') {
      throw new Error(`seed refund of order ${order.id} did not go through`);
    }
  }

  private async payAll(showId: string) {
    const orders = await this.prisma.order.findMany({
      where: {
        showId,
        payment: 'captured',
        refundState: 'none',
        payoutState: { in: ['none', 'sending'] },
      },
      select: { id: true, payoutState: true },
    });
    for (const o of orders) {
      if (o.payoutState === 'none') await this.payouts.pay(o.id);
      else await this.payouts.send(o.id);
    }
  }
}

function refuse(): never {
  throw new Error(
    'seed refused: the database has a workspace but no open seeded show',
  );
}

@Module({
  providers: [
    PrismaService,
    ShowsService,
    BotsJob,
    DemoSales,
    Seeder,
    SeatEvents,
    HoodBus,
    StubProvider,
    PaymentProviders,
    LedgerService,
    TicketsService,
    PayQueues,
    FinishService,
    AuditService,
    RefundsService,
    PayoutsService,
    StripeLister,
    ReconService,
    ConnectService,
    { provide: RNG, useValue: Math.random },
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
