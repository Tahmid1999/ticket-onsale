import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type Hold, Prisma, Provider } from '@prisma/client';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { PURGED_FAN } from '../purge/purge.job';
import { HoodBus } from '../seats/hood-bus';
import { SeatEvents } from '../seats/seat-events';

export const MAX_SEATS_PER_HOLD = 6;

class SeatsTaken extends Error {}

@Injectable()
export class HoldsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SeatEvents,
    private readonly hood: HoodBus,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async take(
    showId: string,
    fanId: string,
    seatIds: string[],
    provider: Provider,
  ) {
    if (seatIds.length > MAX_SEATS_PER_HOLD) {
      throw new BadRequestException({ error: 'too_many' });
    }
    if (seatIds.length === 0 || new Set(seatIds).size !== seatIds.length) {
      throw new BadRequestException({ error: 'bad_seats' });
    }
    const show = await this.prisma.show.findUnique({ where: { id: showId } });
    if (!show || show.mode === 'naive') throw new NotFoundException();
    // A sale after the start, or on a purged workspace, would have no payout or refund
    // path left. Race shows start at creation and are cleaned up with their rows.
    const ws = await this.prisma.workspace.findUniqueOrThrow({
      where: { id: show.workspaceId },
      select: { purgedAt: true },
    });
    const started = show.startsAt <= this.clock.now() || show.endedAt;
    if (show.kind !== 'race' && (started || ws.purgedAt)) {
      throw new ConflictException({ error: 'sales_closed' });
    }
    const fan = await this.prisma.fan.findUniqueOrThrow({
      where: { id: fanId },
    });
    // The race cleanup deletes race shows with their ledger rows, so a real charge there
    // would leave money taken with no record. The stub's authorize route refuses humans in
    // production, so a human hold here would only dead-end at a 403.
    if (show.kind === 'race' && !fan.isBot) {
      throw new ConflictException({ error: 'race_show' });
    }
    const owned = await this.prisma.seat.count({
      where: { showId, id: { in: seatIds } },
    });
    if (owned !== seatIds.length) {
      throw new BadRequestException({ error: 'bad_seats' });
    }

    try {
      const out = await this.events.run(async (tx, mark) => {
        const hold = await tx.hold.create({
          data: {
            showId,
            fanId,
            seatIds,
            provider,
            status: 'held',
          },
        });
        // CLOCK, not SQL now(): a FixedClock test must control when the hold lapses.
        const heldUntil = new Date(this.clock.now().getTime() + show.holdMs);
        // The only thing that decides who gets a seat: status = 'free' in the WHERE.
        // The share lock on the fan waits for an erase that is running and then sees it, so
        // no hold outlives its guest.
        const won = await tx.$queryRaw<{ id: string }[]>`
          UPDATE "Seat" SET status = 'held', "holdId" = ${hold.id}, "heldUntil" = ${heldUntil}
          WHERE "showId" = ${showId} AND id = ANY(${seatIds}) AND status = 'free'
            AND (SELECT "ipHash" FROM "Fan" WHERE id = ${fanId} FOR SHARE) <> ${PURGED_FAN.ipHash}
          RETURNING id`;
        if (won.length < seatIds.length) throw new SeatsTaken();
        await mark(showId, seatIds);
        return { holdId: hold.id, seatIds, heldUntil };
      });
      await this.hood.emit({
        kind: 'hold.taken',
        show: showId,
        detail: { fan: fan.displayName, seats: seatIds.length, provider },
      });
      return out;
    } catch (e) {
      // A unique violation aborts the transaction, so the lookup has to happen out here.
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        const active = await this.activeHold(showId, fanId);
        await this.refused(showId, fan.displayName, 'active_hold');
        throw new ConflictException({
          error: 'active_hold',
          holdId: active?.id,
        });
      }
      if (e instanceof SeatsTaken) {
        const gone = await this.prisma.seat.findMany({
          where: { id: { in: seatIds }, status: { not: 'free' } },
          select: { id: true },
        });
        await this.refused(showId, fan.displayName, 'taken');
        throw new ConflictException({
          error: 'taken',
          seatIds: gone.map((s) => s.id),
        });
      }
      throw e;
    }
  }

  private refused(showId: string, fan: string, reason: string) {
    return this.hood.emit({
      kind: 'hold.refused',
      show: showId,
      detail: { fan, reason },
    });
  }

  activeHold(showId: string, fanId: string) {
    return this.prisma.hold.findFirst({
      where: { showId, fanId, status: { in: ['held', 'paying'] } },
    });
  }

  async mine(showId: string, fanId: string) {
    const hold = await this.activeHold(showId, fanId);
    if (!hold) throw new NotFoundException();
    const seat = await this.prisma.seat.findFirst({
      where: { holdId: hold.id },
      select: { heldUntil: true, payingUntil: true },
    });
    return {
      holdId: hold.id,
      seatIds: hold.seatIds,
      status: hold.status,
      heldUntil: seat?.heldUntil ?? null,
      payingUntil: seat?.payingUntil ?? null,
    };
  }

  async release(holdId: string, fanId: string) {
    const hold = await this.prisma.hold.findUnique({
      where: { id: holdId },
      include: { fan: true },
    });
    if (!hold || hold.fanId !== fanId) throw new NotFoundException();
    if (hold.status === 'paying') {
      throw new ConflictException({ error: 'paying' });
    }
    if (hold.status !== 'held') {
      throw new ConflictException({ error: 'not_active' });
    }
    await this.events.run(async (tx, mark) => {
      if (!(await this.free(tx, holdId))) {
        throw new ConflictException({ error: 'paying' });
      }
      await mark(hold.showId, hold.seatIds);
    });
    await this.announceRelease(hold, hold.fan.displayName);
  }

  // Conditional on status so a hold that moved to paying meanwhile is not yanked back.
  async free(tx: Prisma.TransactionClient, holdId: string) {
    const moved = await tx.hold.updateMany({
      where: { id: holdId, status: 'held' },
      data: { status: 'released' },
    });
    if (moved.count === 0) return false;
    await tx.seat.updateMany({
      where: { holdId, status: 'held' },
      data: { status: 'free', holdId: null, heldUntil: null },
    });
    return true;
  }

  announceRelease(hold: Hold, fan: string) {
    return this.hood.emit({
      kind: 'hold.released',
      show: hold.showId,
      detail: { fan, seats: hold.seatIds.length },
    });
  }
}
