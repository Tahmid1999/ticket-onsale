import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';

const MAX_FLAGS = 100;

// Swapping the first character changes the signature's bytes; the last one can hold unused bits.
function forge(payload: string, signature: string) {
  const first = signature[0] === 'A' ? 'B' : 'A';
  return `${payload}.${first}${signature.slice(1)}`;
}

@Injectable()
export class DoorPanelService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async doorsOf(showId: string) {
    const tenant = this.prisma.forTenant();
    const show = await tenant.show.findFirst({ where: { id: showId } });
    if (!show) throw new NotFoundException();
    const seats = await tenant.seat.findMany({
      where: { showId },
      distinct: ['door'],
      orderBy: { door: 'asc' },
      select: { door: true },
    });
    return seats.map((s) => s.door);
  }

  async panel(showId: string) {
    const doors = await this.doorsOf(showId);
    const tenant = this.prisma.forTenant();
    const [sold, admitted, devices, flags] = await Promise.all([
      tenant.ticket.groupBy({
        by: ['door'],
        where: { seat: { showId }, revokedAt: null },
        _count: true,
      }),
      tenant.doorScan.groupBy({
        by: ['door'],
        where: {
          showId,
          result: 'admitted',
          duplicateOf: null,
          ticketId: { not: null },
        },
        _count: true,
      }),
      tenant.doorDevice.findMany({
        where: { showId, revokedAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.flags(showId),
    ]);
    const at = (rows: { door: number; _count: number }[], door: number) =>
      rows.find((r) => r.door === door)?._count ?? 0;
    return {
      doors: doors.map((door) => ({
        door,
        sold: at(sold, door),
        in: at(admitted, door),
        devices: devices
          .filter((d) => d.door === door)
          .map(({ id, label, lastSeenAt, pending }) => ({
            id,
            label,
            lastSeenAt,
            pending,
          })),
      })),
      flags,
    };
  }

  private async flags(showId: string) {
    const tenant = this.prisma.forTenant();
    const scans = await tenant.doorScan.findMany({
      where: {
        showId,
        OR: [
          { duplicateOf: { not: null } },
          { override: true },
          { revokedFlag: true },
        ],
      },
      orderBy: [{ correctedAt: 'desc' }, { id: 'desc' }],
      take: MAX_FLAGS,
      include: {
        device: { select: { label: true } },
        ticket: { select: { seat: { select: { label: true } } } },
      },
    });
    const firsts = await tenant.doorScan.findMany({
      where: { id: { in: scans.flatMap((s) => s.duplicateOf ?? []) } },
      include: { device: { select: { label: true } } },
    });
    const byId = new Map(firsts.map((s) => [s.id, s]));
    return scans.flatMap((s) => {
      const flag = (kind: 'duplicate' | 'override' | 'revoked') => ({
        // One scan can be flagged for more than one reason.
        id: `${s.id}:${kind}`,
        kind,
        seat: s.ticket?.seat.label ?? '?',
        door: s.door,
        deviceLabel: s.device.label,
        at: s.correctedAt,
      });
      const first = s.duplicateOf ? byId.get(s.duplicateOf) : undefined;
      return [
        ...(first
          ? [
              {
                ...flag('duplicate'),
                otherDoor: first.door,
                otherDeviceLabel: first.device.label,
                otherAt: first.correctedAt,
              },
            ]
          : []),
        ...(s.override ? [flag('override')] : []),
        ...(s.revokedFlag ? [flag('revoked')] : []),
      ];
    });
  }

  async revoke(showId: string, deviceId: string) {
    const tenant = this.prisma.forTenant();
    const device = await tenant.doorDevice.findFirst({
      where: { id: deviceId, showId },
    });
    if (!device) throw new NotFoundException();
    await tenant.doorDevice.updateMany({
      where: { id: deviceId, revokedAt: null },
      data: { revokedAt: this.clock.now() },
    });
  }

  // Shown to anyone who opens the demo, so only tickets that bots bought on the stub: a
  // person's ticket would let a stranger in on their seat.
  async samples(showId: string) {
    const doors = await this.doorsOf(showId);
    const rows = await this.prisma.forTenant().ticket.findMany({
      where: {
        order: {
          showId,
          isSimulated: true,
          hold: { provider: 'stub' },
          fan: { isBot: true },
        },
        // A ticket already in would scan red and look like a fault.
        OR: [
          { revokedAt: { not: null } },
          { scans: { none: { result: 'admitted' } } },
        ],
      },
      orderBy: [{ door: 'asc' }, { seat: { label: 'asc' } }],
      include: { seat: { select: { label: true } } },
    });
    const good = rows.find((t) => !t.revokedAt);
    const door = good?.door ?? doors[0];
    const other = rows.find((t) => !t.revokedAt && t.door !== door);
    const refunded = rows.find((t) => t.revokedAt);
    const sample = (kind: string, t?: (typeof rows)[number], text?: string) =>
      t
        ? [
            {
              kind,
              seat: t.seat.label,
              door: t.door,
              text: text ?? `${t.payload}.${t.signature}`,
            },
          ]
        : [];
    return {
      door,
      tickets: [
        ...sample('good', good),
        ...sample('other_door', other),
        ...sample('refunded', refunded),
        ...sample('forged', good, good && forge(good.payload, good.signature)),
      ],
    };
  }
}
