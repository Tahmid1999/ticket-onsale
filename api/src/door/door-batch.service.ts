import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { Prisma, ScanResult, type DoorDevice } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { HoodBus } from '../seats/hood-bus';
import { TX_OPTIONS } from '../tx-options';
import { deviceRevoked } from './door.guard';
import { DoorService } from './door.service';

const MAX_SCANS = 200;
const INT_MAX = 2 ** 31 - 1;

type Scan = {
  seq: number;
  ticketId: string | null;
  scannedAt: Date;
  result: ScanResult;
  override: boolean;
};

const badBatch = () => new BadRequestException({ code: 'bad_batch' });

function parseCount(v: unknown, min: number) {
  if (!Number.isInteger(v)) throw badBatch();
  const n = v as number;
  if (n < min || n > INT_MAX) throw badBatch();
  return n;
}

// Four-digit years only: Date also takes years that Postgres would refuse to store.
function parseTime(v: unknown) {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT/.test(v)) throw badBatch();
  const at = new Date(v);
  if (Number.isNaN(at.getTime())) throw badBatch();
  return at;
}

function parseScan(v: unknown): Scan {
  if (typeof v !== 'object' || v === null) throw badBatch();
  const s = v as Record<string, unknown>;
  if (typeof s.result !== 'string' || !Object.hasOwn(ScanResult, s.result)) {
    throw badBatch();
  }
  const result = s.result as ScanResult;
  return {
    seq: parseCount(s.seq, 1),
    // A forged code can carry any text as its id. Refusing the batch over it would leave
    // the phone resending the same scans for ever.
    ticketId:
      typeof s.ticketId === 'string' && /^[\w-]{1,64}$/.test(s.ticketId)
        ? s.ticketId
        : null,
    scannedAt: parseTime(s.scannedAt),
    result,
    override: s.override === true && result === 'admitted',
  };
}

function parseBatch(body: Record<string, unknown>) {
  const { scans } = body;
  if (!Array.isArray(scans) || scans.length > MAX_SCANS) throw badBatch();
  return {
    sentAt: parseTime(body.sentAt),
    pending: parseCount(body.pending, 0),
    scans: scans.map(parseScan).sort((a, b) => a.seq - b.seq),
  };
}

@Injectable()
export class DoorBatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly door: DoorService,
    private readonly audit: AuditService,
    private readonly hood: HoodBus,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async apply(device: DoorDevice, body: Record<string, unknown>) {
    const { sentAt, pending, scans } = parseBatch(body);
    const receivedAt = this.clock.now();
    const offset = receivedAt.getTime() - sentAt.getTime();
    // No scan is older than the phone's join or newer than the batch that brought it,
    // whatever its clock did in between.
    const correct = (at: Date) =>
      new Date(
        Math.min(
          Math.max(at.getTime() + offset, device.createdAt.getTime()),
          receivedAt.getTime(),
        ),
      );

    const { stored, reply } = await this.prisma.$transaction(async (tx) => {
      // The row lock also puts one phone's batches in line, so a resend waits for the first.
      const alive = await tx.doorDevice.updateMany({
        where: { id: device.id, revokedAt: null },
        data: { lastSeenAt: receivedAt, clockOffsetMs: offset, pending },
      });
      if (!alive.count) throw deviceRevoked();

      const tickets = await this.lockTickets(tx, device.showId, scans);
      const stored = await tx.doorScan.createManyAndReturn({
        data: scans.map((s) => {
          const known = s.ticketId !== null && tickets.has(s.ticketId);
          const revokedAt = known ? tickets.get(s.ticketId!) : null;
          const correctedAt = correct(s.scannedAt);
          return {
            ...s,
            ticketId: known ? s.ticketId : null,
            deviceId: device.id,
            workspaceId: device.workspaceId,
            showId: device.showId,
            door: device.door,
            correctedAt,
            receivedAt,
            revokedFlag:
              s.result === 'admitted' && !!revokedAt && correctedAt > revokedAt,
          };
        }),
        skipDuplicates: true,
      });
      if (stored.length) await this.pickWinners(tx, [...tickets.keys()]);
      for (const s of stored.filter((s) => s.override)) {
        await this.audit.write(tx, {
          workspaceId: device.workspaceId,
          actor: device.id,
          role: 'door',
          action: 'door.override',
          entity: 'door_scan',
          entityId: s.id,
          after: { ticketId: s.ticketId, door: s.door, device: device.label },
        });
      }
      const last = await tx.doorScan.aggregate({
        where: { deviceId: device.id },
        _max: { seq: true },
      });
      const reply = {
        accepted: stored.length,
        lastSeq: last._max.seq ?? 0,
        version: await this.door.version(tx, device),
      };
      return { stored, reply };
    }, TX_OPTIONS);

    if (stored.length) {
      await this.hood.emit({
        kind: 'door batch',
        show: device.showId,
        detail: {
          door: device.door,
          scans: stored.length,
          admitted: stored.filter((s) => s.result === 'admitted').length,
        },
      });
    }
    return reply;
  }

  // Locked before the scans go in: their foreign key takes a share lock on the ticket, and
  // two batches that both hold one could never upgrade it. In id order for the same reason.
  private async lockTickets(
    tx: Prisma.TransactionClient,
    showId: string,
    scans: Scan[],
  ) {
    const ids = scans.flatMap((s) => s.ticketId ?? []);
    if (!ids.length) return new Map<string, Date | null>();
    const rows = await tx.$queryRaw<{ id: string; revokedAt: Date | null }[]>`
      SELECT t."id", t."revokedAt" FROM "Ticket" t
      JOIN "Seat" s ON s."id" = t."seatId"
      WHERE s."showId" = ${showId} AND t."id" IN (${Prisma.join(ids)})
      ORDER BY t."id" FOR UPDATE OF t`;
    return new Map(rows.map((r) => [r.id, r.revokedAt]));
  }

  // Worked out again from every stored scan, so the order the batches arrive in does not matter.
  private async pickWinners(tx: Prisma.TransactionClient, ids: string[]) {
    if (!ids.length) return;
    await tx.$executeRaw`
      UPDATE "DoorScan" d SET "duplicateOf" = NULLIF(w."first", d."id")
      FROM (
        SELECT "id", first_value("id") OVER (
          PARTITION BY "ticketId" ORDER BY "correctedAt", "id"
        ) AS "first"
        FROM "DoorScan"
        WHERE "ticketId" IN (${Prisma.join(ids)}) AND "result" = 'admitted'
      ) w
      WHERE d."id" = w."id"
        AND d."duplicateOf" IS DISTINCT FROM NULLIF(w."first", d."id")`;
  }
}
