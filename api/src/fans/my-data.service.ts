import { randomBytes } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type { Hold, Prisma } from '@prisma/client';
import { CLOCK, type Clock } from '../clock';
import { HoldsService } from '../holds/holds.service';
import { PrismaService } from '../prisma.service';
import { PURGED_FAN } from '../purge/purge.job';
import { QueueService } from '../queue/queue.service';
import { SeatEvents } from '../seats/seat-events';
import { FansService } from './fans.service';

const SHOW = { select: { id: true, title: true, startsAt: true } } as const;
const SEAT = { select: { label: true } } as const;
const OLDEST_FIRST = { createdAt: 'asc' } as const;

const noSuchGuest = () => new UnauthorizedException('no fan cookie');

// Every column is named, so a new one on these tables is not handed out by accident.
const HOLD = {
  id: true,
  show: SHOW,
  seatIds: true,
  status: true,
  provider: true,
  paymentIntentId: true,
  extended: true,
  createdAt: true,
} satisfies Prisma.HoldSelect;

const ORDER = {
  id: true,
  show: SHOW,
  holdId: true,
  totalCents: true,
  payment: true,
  chargeId: true,
  isSimulated: true,
  createdAt: true,
  refundState: true,
  refundId: true,
  refundedAt: true,
  lines: {
    select: {
      seat: SEAT,
      grossCents: true,
      vatBps: true,
      vatCents: true,
      netCents: true,
    },
  },
  tickets: {
    select: {
      id: true,
      seat: SEAT,
      door: true,
      payload: true,
      signature: true,
      createdAt: true,
      revokedAt: true,
      scans: {
        select: { correctedAt: true, door: true, result: true },
        orderBy: { correctedAt: 'asc' },
      },
    },
  },
} satisfies Prisma.OrderSelect;

@Injectable()
export class MyDataService {
  private readonly log = new Logger(MyDataService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fans: FansService,
    private readonly holds: HoldsService,
    private readonly queue: QueueService,
    private readonly events: SeatEvents,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async export(fanId: string) {
    const fan = await this.fans.find(fanId);
    if (!fan) throw noSuchGuest();
    const mine = { where: { fanId }, orderBy: OLDEST_FIRST };
    const [holds, orders] = await Promise.all([
      this.prisma.hold.findMany({ ...mine, select: HOLD }),
      this.prisma.order.findMany({ ...mine, select: ORDER }),
    ]);
    return {
      exportedAt: this.clock.now(),
      guest: {
        id: fan.id,
        displayName: fan.displayName,
        addressHash: fan.ipHash,
        createdAt: fan.createdAt,
      },
      holds,
      orders: orders.map((o) => ({
        ...o,
        lines: o.lines.map((l) => ({ ...l, seat: l.seat.label })),
        tickets: o.tickets.map((t) => ({
          ...t,
          seat: t.seat.label,
          scans: t.scans.map(({ correctedAt, ...s }) => ({
            at: correctedAt,
            ...s,
          })),
        })),
      })),
    };
  }

  async erase(fanId: string) {
    const displayName = `deleted-${randomBytes(4).toString('hex')}`;
    const released = await this.events.run(async (tx, mark) => {
      // Fan row first. A hold being taken locks it too, so that hold is either in already
      // and released below, or refused.
      const erased = await tx.fan.updateMany({
        where: { id: fanId, ipHash: { not: PURGED_FAN.ipHash } },
        data: { displayName, ipHash: PURGED_FAN.ipHash },
      });
      if (!erased.count) throw noSuchGuest();

      const held = await tx.hold.findMany({
        where: { fanId, status: 'held' },
        orderBy: { showId: 'asc' },
      });
      const freed: Hold[] = [];
      for (const hold of held) {
        if (await this.holds.free(tx, hold.id)) freed.push(hold);
      }
      // After the release, so a payment that got to a hold first is seen here.
      const paying = await tx.hold.count({
        where: { fanId, status: 'paying' },
      });
      if (paying) throw new ConflictException({ error: 'paying' });

      // With no hold left that could still be sold, these are all the tickets there will be.
      await this.revokeUnused(tx, fanId);
      // Last, because a refund or a failed capture locks its tickets before the show row.
      for (const hold of freed) await mark(hold.showId, hold.seatIds);
      return freed;
    });

    // The erase is committed and cannot be asked for again, so Redis must not fail it. A
    // place left behind drops out by itself once the fan stops polling.
    try {
      await this.queue.leaveAll(fanId);
      for (const hold of released) {
        await this.holds.announceRelease(hold, displayName);
      }
    } catch (e) {
      this.log.error(`after erasing ${fanId}: ${(e as Error).message}`);
    }
  }

  // Orders before tickets, as a refund and a failed capture lock them, and tickets in id
  // order, as the door batch does; any other order can deadlock with one of those.
  private async revokeUnused(tx: Prisma.TransactionClient, fanId: string) {
    await tx.$queryRaw`
      SELECT "id" FROM "Order" WHERE "fanId" = ${fanId} ORDER BY "id" FOR UPDATE`;
    await tx.$queryRaw`
      SELECT t."id" FROM "Ticket" t JOIN "Order" o ON o."id" = t."orderId"
      WHERE o."fanId" = ${fanId} ORDER BY t."id" FOR UPDATE OF t`;
    // Read after the wait, so a scan stored in the meantime keeps its ticket.
    await tx.ticket.updateMany({
      where: {
        order: { fanId },
        revokedAt: null,
        scans: { none: { result: 'admitted' } },
      },
      data: { revokedAt: this.clock.now() },
    });
  }
}
