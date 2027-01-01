import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationShutdown,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import Redis from 'ioredis';
import { AuditService } from '../audit/audit.service';
import { CLOCK, type Clock } from '../clock';
import { addConnectCreate } from '../connect/connect.job';
import { connectConfigured } from '../connect/connect.service';
import { HOUR, ipHash } from '../fans/fans.service';
import { limit } from '../limits';
import { PrismaService } from '../prisma.service';
import { makeQueue, QUEUES } from '../queues';
import type { BotsData } from '../race/bots.job';
import { botsKey, RACE_MAX_MS } from '../race/race.service';
import { REDIS } from '../redis';
import { createShowIn } from '../shows/shows.service';
import { TEMPLATES, type TemplateKey } from '../shows/venue-templates';
import { TX_OPTIONS } from '../tx-options';
import type { OrgCtx } from './roles.decorator';

const MIN = 60_000;

export type Tier = { fromCents: number; toCents: number };

function parseTiers(v: unknown): Tier[] {
  const ok =
    Array.isArray(v) &&
    v.length > 0 &&
    v.every((t: Record<string, unknown> | null) => {
      const from = t?.fromCents;
      const to = t?.toCents;
      return (
        Number.isInteger(from) &&
        Number.isInteger(to) &&
        (to as number) >= 100 &&
        (to as number) <= 100_000
      );
    });
  if (!ok || v.length > 10)
    throw new BadRequestException({ code: 'bad_tiers' });
  const tiers = v as Tier[];
  // Tiers apply one after another, so 3500->4000 then 4000->4500 would move a seat twice.
  const froms = new Set(tiers.map((t) => t.fromCents));
  if (froms.size !== tiers.length || tiers.some((t) => froms.has(t.toCents))) {
    throw new BadRequestException({ code: 'bad_tiers' });
  }
  return tiers;
}

@Injectable()
export class WorkspacesService implements OnApplicationShutdown {
  private readonly log = new Logger(WorkspacesService.name);
  private queue?: ReturnType<typeof makeQueue>;
  private connectQueue?: ReturnType<typeof makeQueue>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async create(
    ip: string,
    body: { template?: unknown; title?: unknown; startsAt?: unknown },
  ) {
    const { template, title } = body ?? {};
    if (
      typeof template !== 'string' ||
      !Object.hasOwn(TEMPLATES, template) ||
      typeof title !== 'string' ||
      title.trim() === '' ||
      title.length > 80
    ) {
      throw new BadRequestException({ code: 'bad_input' });
    }
    const now = this.clock.now();
    if (body.startsAt !== undefined && typeof body.startsAt !== 'string') {
      throw new BadRequestException({ code: 'starts_at_range' });
    }
    const startsAt =
      body.startsAt === undefined
        ? new Date(now.getTime() + 30 * MIN)
        : new Date(body.startsAt);
    const ahead = startsAt.getTime() - now.getTime();
    if (!(ahead >= 5 * MIN && ahead <= 23 * HOUR)) {
      throw new BadRequestException({ code: 'starts_at_range' });
    }
    const hash = ipHash(ip);
    if (!(await limit(this.redis, `ws:${hash}`, 3, 24 * HOUR))) {
      throw new HttpException({ code: 'workspace_limit' }, 429);
    }

    const out = await this.prisma.$transaction(async (tx) => {
      const ws = await tx.workspace.create({
        data: {
          slug: `ws-${randomBytes(4).toString('hex')}`,
          name: title,
          isSeeded: false,
          createdIpHash: hash,
        },
      });
      const member = await tx.member.create({
        data: { workspaceId: ws.id, role: 'owner', label: 'owner 1' },
      });
      const venue = await tx.venue.create({
        data: { workspaceId: ws.id, template, name: title },
      });
      const show = await createShowIn(tx, {
        workspaceId: ws.id,
        venueId: venue.id,
        title,
        startsAt,
        onSaleAt: now,
        payoutAt: new Date(startsAt.getTime() + 2 * MIN),
        mode: 'real',
        kind: 'onsale',
        template: template as TemplateKey,
      });
      await this.audit.write(tx, {
        workspaceId: ws.id,
        actor: member.id,
        role: 'owner',
        action: 'show.create',
        entity: 'show',
        entityId: show.id,
        // No title: nobody can edit this log, so the purge couldn't take it out again.
        after: { template, startsAt },
      });
      return { workspaceId: ws.id, showId: show.id, memberId: member.id };
    }, TX_OPTIONS);
    // The stub needs no account. A failed enqueue leaves the workspace without one, which
    // payouts already treat as not ready; it must not undo a workspace the visitor has.
    if (connectConfigured()) {
      this.connectQueue ??= makeQueue(QUEUES.connect);
      await addConnectCreate(this.connectQueue, out.workspaceId, ip).catch(
        (e: unknown) =>
          this.log.warn(`connect.create not queued: ${String(e)}`),
      );
    }
    return out;
  }

  async onApplicationShutdown() {
    await Promise.all([this.queue?.close(), this.connectQueue?.close()]);
  }

  async changePrices(org: OrgCtx, showId: string, rawTiers: unknown) {
    const tenant = this.prisma.forTenant();
    const show = await tenant.show.findFirst({ where: { id: showId } });
    if (!show) throw new NotFoundException();
    const tiers = parseTiers(rawTiers);
    return tenant.$transaction(async (tx) => {
      let changed = 0;
      for (const t of tiers) {
        const sold = await tx.seat.count({
          where: { showId, priceCents: t.fromCents, status: 'sold' },
        });
        if (sold > 0) throw new ConflictException({ code: 'tier_has_sales' });
        const res = await tx.seat.updateMany({
          // A seat sold after the count above keeps the price it sold at.
          where: { showId, priceCents: t.fromCents, status: { not: 'sold' } },
          data: { priceCents: t.toCents },
        });
        changed += res.count;
      }
      await this.audit.write(tx as unknown as Prisma.TransactionClient, {
        workspaceId: org.workspaceId,
        actor: org.memberId,
        role: org.role,
        action: 'price.change',
        entity: 'show',
        entityId: showId,
        before: { tiers: tiers.map((t) => t.fromCents) },
        after: { tiers },
      });
      return { changed };
    }, TX_OPTIONS);
  }

  async sendBots(org: OrgCtx, showId: string) {
    const show = await this.prisma
      .forTenant()
      .show.findFirst({ where: { id: showId } });
    if (!show) throw new NotFoundException();
    const fresh = await this.redis.set(
      `bots:ws:${org.workspaceId}`,
      '1',
      'PX',
      MIN,
      'NX',
    );
    if (fresh === null) throw new HttpException({ code: 'bots_cooldown' }, 429);
    const count = Number(process.env.ORG_BOTS || 2000);
    // Set before the job exists, so the show reads as running from the first poll.
    await this.redis.set(botsKey(showId), count, 'PX', RACE_MAX_MS);
    this.queue ??= makeQueue(QUEUES.bots);
    const data: BotsData = { showId, store: 'real', count };
    await this.queue.add('bots', data, {
      removeOnComplete: true,
      removeOnFail: true,
    });
    return { count };
  }
}
