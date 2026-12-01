import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  HttpCode,
  Inject,
  Logger,
  OnApplicationShutdown,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import Redis from 'ioredis';
import { HOUR, ipHash } from '../fans/fans.service';
import { LedgerService } from '../ledger/ledger.service';
import { limit } from '../limits';
import { DUPLICATES_KEY } from '../pay/webhook.controller';
import { PrismaService } from '../prisma.service';
import { CLOCK, type Clock } from '../clock';
import { makeQueue, QUEUES } from '../queues';
import { RaceService } from '../race/race.service';
import { REDIS } from '../redis';
import {
  ADMIN_COOKIE,
  ADMIN_TTL_MS,
  AdminGuard,
  adminCookieValue,
  isAdmin,
} from './admin-auth';

// Everything the public ops view returns is capped, so a page of it can never grow with
// the table behind it. Fan ids and IP hashes are never selected; a fan is its display name.
const MAX_SHOWS = 100;
const MAX_ORDERS = 100;
const MAX_HOLDS = 200;
const MAX_EVENTS = 200;
const MAX_TXNS = 50;
const MAX_RACES = 10;

const CACHE_MS = 2000;
const shortId = (id: string) =>
  createHash('sha256').update(id).digest('hex').slice(0, 8);

@Controller('ops')
export class OpsController implements OnApplicationShutdown {
  private readonly log = new Logger(OpsController.name);
  private rollover?: ReturnType<typeof makeQueue>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly race: RaceService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // Anyone can poll these without a login, and two replicas share Redis, so one query a
  // couple of seconds per endpoint and argument is all the database ever sees.
  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const k = `ops:cache:${key}`;
    // A cache that is down must not take the page with it: compute directly instead.
    const hit = await this.redis.get(k).catch((e) => this.cacheDown(e));
    if (hit) return JSON.parse(hit) as T;
    const value = await load();
    await this.redis
      .set(k, JSON.stringify(value), 'PX', CACHE_MS)
      .catch((e) => this.cacheDown(e));
    return value;
  }

  private warned = false;
  private cacheDown(e: unknown) {
    if (!this.warned) {
      this.warned = true;
      this.log.warn(`ops cache unavailable, querying directly: ${String(e)}`);
    }
    return null;
  }

  private async seatCounts(showIds: string[]) {
    const rows = await this.prisma.seat.groupBy({
      by: ['showId', 'status'],
      where: { showId: { in: showIds } },
      _count: true,
    });
    const out = new Map<
      string,
      Record<'free' | 'held' | 'paying' | 'sold', number>
    >();
    for (const id of showIds) {
      out.set(id, { free: 0, held: 0, paying: 0, sold: 0 });
    }
    for (const r of rows) out.get(r.showId)![r.status] = r._count;
    return out;
  }

  @Get('shows')
  shows() {
    return this.cached('shows', () => this.loadShows());
  }

  private async loadShows() {
    const shows = await this.prisma.show.findMany({
      orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
      take: MAX_SHOWS,
      include: { workspace: { select: { slug: true } } },
    });
    const counts = await this.seatCounts(shows.map((s) => s.id));
    return shows.map((s) => ({
      id: s.id,
      title: s.title,
      workspace: s.workspace.slug,
      mode: s.mode,
      kind: s.kind,
      startsAt: s.startsAt,
      onSaleAt: s.onSaleAt,
      seats: counts.get(s.id),
    }));
  }

  @Get('shows/:id/sales')
  sales(@Param('id') id: string) {
    return this.cached(`sales:${id.slice(0, 40)}`, () => this.loadSales(id));
  }

  private async loadSales(id: string) {
    const show = await this.prisma.show.findUnique({ where: { id } });
    if (!show) throw new NotFoundException();
    // A capture_failed order had its tickets deleted and its seats freed, so it is not a sale.
    const counted = { showId: id, payment: { not: 'capture_failed' as const } };
    const [counts, totals, vat, fee, orders] = await Promise.all([
      this.seatCounts([id]),
      this.prisma.order.aggregate({
        where: counted,
        _sum: { totalCents: true, platformFeeCents: true },
      }),
      this.prisma.orderLine.aggregate({
        where: { order: counted },
        _sum: { vatCents: true },
      }),
      this.prisma.$queryRaw<{ cents: bigint | null }[]>`
        SELECT sum(l."amountCents") AS cents
        FROM "LedgerEntry" l JOIN "Order" o ON o."chargeId" = l.ref
        WHERE o."showId" = ${id} AND l.account = 'stripe_fees'`,
      this.prisma.order.findMany({
        where: { showId: id },
        orderBy: { createdAt: 'desc' },
        take: MAX_ORDERS,
        include: {
          fan: { select: { displayName: true } },
          lines: { select: { seat: { select: { label: true } } } },
        },
      }),
    ]);
    return {
      ...counts.get(id),
      grossCents: totals._sum.totalCents ?? 0,
      vatCents: vat._sum.vatCents ?? 0,
      platformFeeCents: totals._sum.platformFeeCents ?? 0,
      stripeFeeCents: Number(fee[0].cents ?? 0),
      orders: orders.map((o) => ({
        id: o.id,
        fan: o.fan.displayName,
        seats: o.lines.map((l) => l.seat.label).sort(),
        totalCents: o.totalCents,
        platformFeeCents: o.platformFeeCents,
        payment: o.payment,
        isSimulated: o.isSimulated,
        createdAt: o.createdAt,
      })),
    };
  }

  @Get('holds')
  holds(@Query('show') show?: string | string[]) {
    // ?show=a&show=b arrives as an array, which Prisma would take as something else.
    if (Array.isArray(show)) throw new BadRequestException();
    return this.cached(`holds:${(show ?? '').slice(0, 40)}`, () =>
      this.loadHolds(show),
    );
  }

  private async loadHolds(show?: string) {
    const holds = await this.prisma.hold.findMany({
      where: {
        status: { in: ['held', 'paying'] },
        ...(show && { showId: show }),
      },
      orderBy: { createdAt: 'desc' },
      take: MAX_HOLDS,
      include: { fan: { select: { displayName: true } } },
    });
    const seats = await this.prisma.seat.findMany({
      where: { holdId: { in: holds.map((h) => h.id) } },
      select: { holdId: true, label: true, heldUntil: true, payingUntil: true },
    });
    return holds.map((h) => {
      const mine = seats.filter((s) => s.holdId === h.id);
      return {
        id: shortId(h.id),
        show: h.showId,
        fan: h.fan.displayName,
        status: h.status,
        provider: h.provider,
        seats: mine.map((s) => s.label).sort(),
        heldUntil: mine[0]?.heldUntil ?? null,
        payingUntil: mine[0]?.payingUntil ?? null,
        createdAt: h.createdAt,
      };
    });
  }

  @Get('webhooks')
  webhooks() {
    return this.cached('webhooks', () => this.loadWebhooks());
  }

  private async loadWebhooks() {
    const [events, duplicates] = await Promise.all([
      this.prisma.stripeEvent.findMany({
        orderBy: { receivedAt: 'desc' },
        take: MAX_EVENTS,
        select: {
          id: true,
          source: true,
          type: true,
          receivedAt: true,
          processedAt: true,
          result: true,
        },
      }),
      this.redis.get(DUPLICATES_KEY),
    ]);
    return {
      // Stub event ids embed the intent id, and the intent id gives away its client secret,
      // so the public view shows a short hash that cannot be turned back.
      events: events.map((e) => ({ ...e, id: shortId(e.id) })),
      duplicates: Number(duplicates ?? 0),
    };
  }

  @Get('ledger')
  ledgerView() {
    return this.cached('ledger', () => this.loadLedger());
  }

  private async loadLedger() {
    // The newest entries by the createdAt index, not a GROUP BY over the whole table; a
    // transaction has four lines, so this many entries always cover MAX_TXNS of them.
    const recent = await this.prisma.ledgerEntry.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: MAX_TXNS * 8,
      select: { txnId: true },
    });
    const ids = [...new Set(recent.map((r) => r.txnId))].slice(0, MAX_TXNS);
    const entries = await this.prisma.ledgerEntry.findMany({
      where: { txnId: { in: ids } },
      orderBy: { createdAt: 'asc' },
      include: { workspace: { select: { slug: true } } },
    });
    const transactions = ids.map((txnId) => {
      const lines = entries.filter((e) => e.txnId === txnId);
      return {
        txnId,
        createdAt: lines[0].createdAt,
        lines: lines.map((l) => ({
          account: l.account,
          workspace: l.workspace?.slug ?? null,
          amountCents: l.amountCents,
          sim: l.isSimulated,
        })),
      };
    });
    return { transactions, balances: await this.ledger.balances() };
  }

  // Race shows are created in pairs with the same start time, so that time pairs them.
  @Get('races')
  races() {
    return this.cached('races', () => this.loadRaces());
  }

  private async loadRaces() {
    const shows = await this.prisma.show.findMany({
      where: { kind: 'race' },
      orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
      take: MAX_RACES * 2,
    });
    const pairs = new Map<number, { naive?: string; real?: string }>();
    for (const s of shows) {
      const p = pairs.get(s.startsAt.getTime()) ?? {};
      p[s.mode] = s.id;
      pairs.set(s.startsAt.getTime(), p);
    }
    const out = [];
    for (const [at, p] of pairs) {
      if (!p.naive || !p.real) continue;
      const [naive, real] = await Promise.all([
        this.race.counters(p.naive),
        this.race.counters(p.real),
      ]);
      out.push({
        startedAt: new Date(at),
        naive: { showId: p.naive, ...naive },
        real: { showId: p.real, ...real },
      });
    }
    return out;
  }

  @Post('login')
  async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: { password?: unknown },
  ) {
    // Every try counts, right or wrong, so the limit also caps guessing speed.
    if (!(await limit(this.redis, `admin:${ipHash(req.ip ?? '')}`, 5, HOUR))) {
      throw new HttpException(
        { error: 'too_many_tries' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const hash = process.env.ADMIN_PASSWORD_HASH;
    const ok =
      !!hash &&
      typeof body.password === 'string' &&
      (await bcrypt.compare(body.password, hash));
    if (!ok) throw new UnauthorizedException();
    res.cookie(ADMIN_COOKIE, adminCookieValue(this.clock), {
      signed: true,
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: ADMIN_TTL_MS,
      domain: process.env.COOKIE_DOMAIN || undefined,
    });
    return { admin: true };
  }

  @Get('me')
  me(@Req() req: Request) {
    return { admin: isAdmin(req, this.clock) };
  }

  // For a race that got stuck: lets the next one start. Only Redis keys go; every sale,
  // ticket and ledger row stays.
  @Post('race/reset')
  @UseGuards(AdminGuard)
  async resetRace() {
    const keys = ['race:start', 'race:current', 'race:view'];
    let cursor = '0';
    do {
      const [next, found] = await this.redis.scan(
        cursor,
        'MATCH',
        'race:bots:*',
        'COUNT',
        100,
      );
      cursor = next;
      keys.push(...found);
    } while (cursor !== '0');
    return { cleared: await this.redis.del(...keys) };
  }

  // The bots take minutes, so this only queues the job; the worker does the rollover.
  @Post('rollover')
  @UseGuards(AdminGuard)
  @HttpCode(202)
  async startRollover() {
    this.rollover ??= makeQueue(QUEUES.rollover);
    const job = await this.rollover.add('rollover', {});
    return { jobId: job.id };
  }

  async onApplicationShutdown() {
    await this.rollover?.close();
  }
}
