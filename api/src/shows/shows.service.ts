import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Show, ShowKind, ShowMode } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { TX_OPTIONS } from '../tx-options';
import { PRICE_TIERS, TEMPLATES, type TemplateKey } from './venue-templates';

interface Timings {
  holdMs: number;
  payingMs: number;
  extendMs: number;
  admitPerSecond: number;
}

const MIN = 60_000;

// One place for the numbers; race shows (Task 11) read the same table.
export const DEFAULT_TIMINGS: Record<ShowKind, Timings> = {
  onsale: {
    holdMs: 8 * MIN,
    payingMs: 5 * MIN,
    extendMs: 2 * MIN,
    admitPerSecond: 50,
  },
  race: {
    holdMs: 20_000,
    payingMs: 10_000,
    extendMs: 10_000,
    // The queue is what keeps 2,000 bots within what the box can serve. At 30 a second one
    // API on a laptop fell behind, calls waited 5-15 s, and the 20 s holds and 10 s pay
    // windows ran out in that wait; at 20 the real store sold out with no failed bot.
    // 15 leaves room for the smaller VPS.
    admitPerSecond: 15,
  },
};

export interface SeatMap {
  v: number;
  seats: (string | number)[][];
}

interface MapReads {
  running: Promise<SeatMap>;
  next?: Promise<SeatMap>;
}

export interface CreateShowInput {
  workspaceId: string;
  venueId: string;
  title: string;
  startsAt: Date;
  onSaleAt: Date;
  mode: ShowMode;
  kind: ShowKind;
  timings?: Partial<Timings>;
  template?: TemplateKey;
  payoutAt?: Date;
}

// Shared with workspace creation, which has its own transaction.
export async function createShowIn(
  tx: Prisma.TransactionClient,
  input: CreateShowInput,
): Promise<Show> {
  const { timings, template = 'theatre', ...fields } = input;
  const show = await tx.show.create({
    data: { ...fields, ...DEFAULT_TIMINGS[input.kind], ...timings },
  });
  await tx.seat.createMany({
    data: TEMPLATES[template]().map((s) => ({ ...s, showId: show.id })),
  });
  return show;
}

@Injectable()
export class ShowsService {
  private readonly mapReads = new Map<string, MapReads>();

  constructor(private readonly prisma: PrismaService) {}

  async createShow(input: CreateShowInput): Promise<Show> {
    return this.prisma.$transaction((tx) => createShowIn(tx, input));
  }

  // The race page links here, and the seeded show changes every week, so the web asks
  // instead of carrying an id.
  async demo(now: Date) {
    const show = await this.prisma.show.findFirst({
      where: {
        workspace: { isSeeded: true },
        kind: 'onsale',
        mode: 'real',
        endedAt: null,
        onSaleAt: { lte: now },
      },
      orderBy: [{ startsAt: 'desc' }, { onSaleAt: 'desc' }],
      select: { id: true },
    });
    if (!show) throw new NotFoundException('no demo show');
    return show;
  }

  async describe(id: string) {
    const show = await this.prisma.show.findUnique({
      where: { id },
      include: { venue: true },
    });
    if (!show) throw new NotFoundException('show not found');
    // Only the seeded theatre has the named tiers; other templates list what their seats cost.
    const prices =
      show.venue.template === 'theatre500'
        ? PRICE_TIERS
        : (
            await this.prisma.seat.groupBy({
              by: ['priceCents'],
              where: { showId: id },
              orderBy: { priceCents: 'desc' },
            })
          ).map((g) => ({
            label: `${g.priceCents / 100}`,
            cents: g.priceCents,
          }));
    return {
      id: show.id,
      title: show.title,
      startsAt: show.startsAt,
      onSaleAt: show.onSaleAt,
      venue: { id: show.venue.id, name: show.venue.name },
      prices,
      kind: show.kind,
      seatVersion: show.seatVersion,
      // The page draws a hold as a ring, which needs the whole length, not only the end.
      holdMs: show.holdMs,
      payingMs: show.payingMs,
    };
  }

  // Everybody who is let in asks for the map at once, and each read keeps a database
  // connection for a whole transaction, so fans share reads. Never one that is already
  // running, though: it can be older than a change the fan's socket has just told about.
  seatMap(id: string): Promise<SeatMap> {
    const reads = this.mapReads.get(id);
    if (!reads) return this.startMapRead(id);
    const start = () => this.startMapRead(id);
    return (reads.next ??= reads.running.then(start, start));
  }

  private startMapRead(id: string) {
    const reads: MapReads = { running: this.readSeatMap(id) };
    this.mapReads.set(id, reads);
    const done = () => {
      if (!reads.next) this.mapReads.delete(id);
    };
    void reads.running.then(done, done);
    return reads.running;
  }

  private async readSeatMap(id: string): Promise<SeatMap> {
    // A snapshot read: under read committed a hold could commit between the two reads and
    // the client would get a version that does not match its seats.
    // Interactive, not the array form: only an interactive transaction takes a maxWait, and
    // the seat map is read by every waiting fan while a race holds the pool.
    const [show, seats] = await this.prisma.$transaction(
      async (tx) => [
        await tx.show.findUnique({
          where: { id },
          select: { seatVersion: true },
        }),
        await tx.seat.findMany({
          where: { showId: id },
          orderBy: [{ section: 'asc' }, { row: 'asc' }, { number: 'asc' }],
        }),
      ],
      { isolationLevel: 'RepeatableRead', ...TX_OPTIONS },
    );
    if (!show) throw new NotFoundException('show not found');
    return {
      v: show.seatVersion,
      seats: seats.map((s) => [s.id, s.label, s.status, s.priceCents, s.door]),
    };
  }
}
