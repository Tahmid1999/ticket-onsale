import { createHash, randomBytes, randomInt } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { DoorDevice, Prisma } from '@prisma/client';
import Redis from 'ioredis';
import { CLOCK, type Clock } from '../clock';
import { HOUR, ipHash } from '../fans/fans.service';
import { limit } from '../limits';
import { PrismaService } from '../prisma.service';
import { REDIS } from '../redis';
import { TicketsService } from '../tickets/tickets.service';
import { hashSecret } from './door.guard';

// No I, O, 0 or 1: the code is read off one screen and typed into another.
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const CODE_TTL_MS = 24 * HOUR;
const LABEL_MAX = 40;

const SHOW = { select: { id: true, title: true, startsAt: true } } as const;

export const slowDown = () => new HttpException({ code: 'slow_down' }, 429);

function cleanLabel(label: unknown) {
  if (typeof label !== 'string') return '';
  return label.replace(/\p{C}/gu, '').trim().slice(0, LABEL_MAX);
}

@Injectable()
export class DoorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tickets: TicketsService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async createCode(showId: string, memberId: string) {
    const tenant = this.prisma.forTenant();
    const show = await tenant.show.findFirst({ where: { id: showId } });
    if (!show) throw new NotFoundException();
    const code = Array.from(
      { length: CODE_LENGTH },
      () => CODE_CHARS[randomInt(CODE_CHARS.length)],
    ).join('');
    const now = this.clock.now();
    const expiresAt = new Date(now.getTime() + CODE_TTL_MS);
    await tenant.doorCode.create({
      data: {
        workspaceId: show.workspaceId,
        showId,
        codeHash: hashSecret(code),
        createdBy: memberId,
        createdAt: now,
        expiresAt,
      },
    });
    return { code, expiresAt };
  }

  // Counted before the code is looked at, so guessing costs the same as knowing.
  private async findCode(ip: string, code: unknown) {
    if (!(await limit(this.redis, `door:join:${ipHash(ip)}`, 10, HOUR / 6))) {
      throw slowDown();
    }
    const typed =
      typeof code === 'string' ? code.replace(/[\s-]/g, '').toUpperCase() : '';
    const found = await this.prisma.doorCode.findUnique({
      where: { codeHash: hashSecret(typed) },
      include: {
        show: SHOW,
        workspace: { select: { name: true, purgedAt: true } },
      },
    });
    if (
      !found ||
      found.expiresAt <= this.clock.now() ||
      found.workspace.purgedAt
    ) {
      throw new NotFoundException({ code: 'bad_code' });
    }
    return found;
  }

  private async doorsOf(showId: string) {
    const seats = await this.prisma.seat.findMany({
      where: { showId },
      distinct: ['door'],
      orderBy: { door: 'asc' },
      select: { door: true },
    });
    return seats.map((s) => s.door);
  }

  async lookup(ip: string, code: unknown) {
    const found = await this.findCode(ip, code);
    return {
      show: found.show,
      workspace: { name: found.workspace.name },
      doors: await this.doorsOf(found.showId),
    };
  }

  async join(
    ip: string,
    body: { code?: unknown; door?: unknown; label?: unknown },
  ) {
    const { showId, workspaceId, show } = await this.findCode(ip, body.code);
    const door = (await this.doorsOf(showId)).find((d) => d === body.door);
    if (door === undefined) throw new BadRequestException({ code: 'bad_door' });
    const token = randomBytes(32).toString('base64url');
    const now = this.clock.now();
    const joined = await this.prisma.doorDevice.count({ where: { showId } });
    const device = await this.prisma.doorDevice.create({
      data: {
        workspaceId,
        showId,
        door,
        label: cleanLabel(body.label) || `Phone ${joined + 1}`,
        tokenHash: hashSecret(token),
        createdAt: now,
        lastSeenAt: now,
      },
    });
    return { token, deviceId: device.id, show, door };
  }

  // The newest row counts too: a failed capture deletes its tickets, and one sold right
  // after would leave the count where it was.
  async version(
    db: Prisma.TransactionClient,
    { showId, door }: Pick<DoorDevice, 'showId' | 'door'>,
  ) {
    const seat = { showId };
    const tickets = await db.ticket.aggregate({
      where: { seat, door, revokedAt: null },
      _count: true,
      _max: { createdAt: true },
    });
    const revoked = await db.ticket.aggregate({
      where: { seat, revokedAt: { not: null } },
      _count: true,
      _max: { revokedAt: true },
    });
    const admitted = await db.doorScan.aggregate({
      where: { showId, result: 'admitted', ticketId: { not: null } },
      _count: true,
      _max: { receivedAt: true },
    });
    return createHash('sha256')
      .update(JSON.stringify([showId, door, tickets, revoked, admitted]))
      .digest('base64url')
      .slice(0, 16);
  }

  async manifest(device: DoorDevice) {
    const { showId, door } = device;
    // Read before the lists: a change in between then costs one more fetch, not a stale phone.
    const version = await this.version(this.prisma, device);
    const [show, tickets, revoked, admitted] = await Promise.all([
      this.prisma.show.findUniqueOrThrow({ where: { id: showId }, ...SHOW }),
      this.prisma.ticket.findMany({
        where: { seat: { showId }, door, revokedAt: null },
        select: { id: true, seat: { select: { label: true } } },
      }),
      this.prisma.ticket.findMany({
        where: { seat: { showId }, revokedAt: { not: null } },
        select: { id: true },
      }),
      this.prisma.doorScan.findMany({
        where: {
          showId,
          result: 'admitted',
          duplicateOf: null,
          ticketId: { not: null },
        },
        select: { ticketId: true, correctedAt: true, door: true },
      }),
    ]);
    return {
      show,
      door,
      version,
      publicKeyPem: this.tickets.publicKeyPem(),
      tickets: tickets.map((t) => ({ id: t.id, seat: t.seat.label })),
      revoked: revoked.map((t) => t.id),
      admitted: admitted.map((a) => ({
        ticketId: a.ticketId,
        at: a.correctedAt,
        door: a.door,
      })),
    };
  }
}
