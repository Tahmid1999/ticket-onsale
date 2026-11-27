import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CLOCK, type Clock } from '../clock';
import { MAX_SEATS_PER_HOLD } from '../holds/holds.service';
import { LedgerService } from '../ledger/ledger.service';
import { PLATFORM_FEE } from '../pay/finish.service';
import { StubProvider } from '../pay/stub.provider';
import { PrismaService } from '../prisma.service';
import { SeatEvents } from '../seats/seat-events';

export type NaiveSettle = 'ticketed' | 'lost' | 'duplicate' | 'unpaid';

// The race's unsafe store. It shares the queue, the seat map, the bots and the stub with the
// real store; only hold and pay differ, and each difference is a named, common mistake.
// It writes NaiveTicket rows, never Ticket, so the real store's unique seat ticket stays intact.
@Injectable()
export class NaiveService {
  // Test seam: lets a test park one hold between its read and its write.
  beforeWrite: () => Promise<void> = () => Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SeatEvents,
    private readonly ledger: LedgerService,
    private readonly stub: StubProvider,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async hold(showId: string, fanId: string, seatIds: string[]) {
    if (seatIds.length > MAX_SEATS_PER_HOLD) {
      throw new BadRequestException({ error: 'too_many' });
    }
    if (seatIds.length === 0 || new Set(seatIds).size !== seatIds.length) {
      throw new BadRequestException({ error: 'bad_seats' });
    }
    const show = await this.prisma.show.findUnique({ where: { id: showId } });
    if (!show || show.mode !== 'naive') throw new NotFoundException();

    // Flaw 1, read-check-write. The seats are read, checked for 'free' here in code, and
    // written further down by id with no status condition. Two fans who both read before
    // either writes both get the seat; a write that lands after a sale takes a sold seat.
    const seats = await this.prisma.seat.findMany({
      where: { showId, id: { in: seatIds } },
    });
    if (seats.length !== seatIds.length) {
      throw new BadRequestException({ error: 'bad_seats' });
    }
    const taken = seats.filter((s) => s.status !== 'free');
    if (taken.length) {
      throw new ConflictException({
        error: 'taken',
        seatIds: taken.map((s) => s.id),
      });
    }
    await this.beforeWrite();

    const heldUntil = new Date(this.clock.now().getTime() + show.holdMs);
    try {
      return await this.events.run(async (tx, mark) => {
        const hold = await tx.hold.create({
          data: { showId, fanId, seatIds, provider: 'stub', status: 'held' },
        });
        // Row locks in id order only so two overlapping holds cannot deadlock; it checks
        // nothing, the write below still takes the seats whatever they hold now.
        await tx.$queryRaw`
          SELECT id FROM "Seat" WHERE id = ANY(${seatIds}) ORDER BY id FOR UPDATE`;
        await tx.seat.updateMany({
          where: { id: { in: seatIds } },
          data: { status: 'held', holdId: hold.id, heldUntil },
        });
        await mark(showId, seatIds);
        return { holdId: hold.id, seatIds, heldUntil };
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        throw new ConflictException({ error: 'active_hold' });
      }
      throw e;
    }
  }

  async pay(holdId: string, fanId: string) {
    const hold = await this.prisma.hold.findUnique({
      where: { id: holdId },
      include: { show: true },
    });
    if (!hold || hold.fanId !== fanId || hold.show.mode !== 'naive') {
      throw new NotFoundException();
    }
    if (hold.status !== 'held') {
      throw new ConflictException({ error: 'not_active' });
    }
    const seats = await this.prisma.seat.findMany({
      where: { id: { in: hold.seatIds } },
      select: { priceCents: true },
    });
    // Flaw 2, timer hold with an immediate charge. The intent captures on its own as soon as
    // the bank says yes, and the hold stays a plain timer: no paying state, so the sweeper
    // frees the seats at heldUntil whatever the bank screen is doing. A slow authorization
    // then succeeds after the seat went to someone else, and the charge stands.
    // Race shows are bot-only, and bots always pay with the stub.
    const intent = await this.stub.createIntent({
      amountCents: seats.reduce((n, s) => n + s.priceCents, 0),
      captureMethod: 'automatic',
      holdId,
      idempotencyKey: `pi:hold:${holdId}`,
    });
    await this.prisma.hold.update({
      where: { id: holdId },
      data: { paymentIntentId: intent.id },
    });
    return { clientSecret: intent.clientSecret, provider: 'stub' as const };
  }

  // The succeeded webhook for a naive hold. The money is already taken, so it is booked
  // whatever happens to the seats.
  async onSucceeded(holdId: string): Promise<NaiveSettle> {
    const hold = await this.prisma.hold.findUniqueOrThrow({
      where: { id: holdId },
      include: { show: true },
    });
    const pi = hold.paymentIntentId!;
    const paid = await this.stub.captured(pi);
    if (!paid) return 'unpaid';
    const { amountCents } = await this.stub.retrieve(pi);

    const out = await this.events.run(async (tx, mark) => {
      // Hold row first, then seats: the sweeper's release locks in the same order.
      const [row] = await tx.$queryRaw<{ status: string }[]>`
        SELECT status FROM "Hold" WHERE id = ${holdId} FOR UPDATE`;
      if (row.status === 'sold') return 'duplicate' as const;
      await tx.hold.update({ where: { id: holdId }, data: { status: 'sold' } });
      const seats = await tx.$queryRaw<{ id: string; status: string }[]>`
        SELECT id, status FROM "Seat" WHERE id = ANY(${hold.seatIds})
        ORDER BY id FOR UPDATE`;
      // The naive store trusts its own hold row, not the seat. Flaw 1: a hold the timer has
      // not released sells every seat it took, even one another fan's later write took
      // over, so two fans who both read 'free' both get a ticket. Flaw 2: once the timer has
      // released the hold, a seat now held or sold by someone else gets no ticket, and the
      // charge stands. A released seat nobody took is simply sold.
      const sell =
        row.status === 'held'
          ? seats
          : seats.filter((s) => s.status === 'free');
      if (sell.length) {
        const ids = sell.map((s) => s.id);
        await tx.seat.updateMany({
          where: { id: { in: ids } },
          data: { status: 'sold', holdId, heldUntil: null },
        });
        await tx.naiveTicket.createMany({
          data: ids.map((seatId) => ({
            showId: hold.showId,
            seatId,
            fanId: hold.fanId,
            chargeId: paid.chargeId,
          })),
        });
        await mark(hold.showId, ids);
      }
      await this.ledger.post(tx, {
        ref: paid.chargeId,
        isSimulated: true,
        lines: this.ledger.captureLines({
          grossCents: amountCents,
          platformFeeCents: Math.round(amountCents * PLATFORM_FEE),
          stripeFeeCents: paid.feeCents,
          workspaceId: hold.show.workspaceId,
          sim: true,
        }),
      });
      return sell.length === hold.seatIds.length
        ? ('ticketed' as const)
        : ('lost' as const);
    });
    return out;
  }
}
