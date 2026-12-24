import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { CLOCK, type Clock } from '../clock';
import { ConnectService } from '../connect/connect.service';
import { PrismaService } from '../prisma.service';
import { KEEP_JOBS, makeQueue, makeWorker, QUEUES } from '../queues';
import { RACE_SLUG } from '../race/race.service';
import { TX_OPTIONS } from '../tx-options';

const DAY = 86_400_000;
const BATCH = 100;
export const PURGE_REPEAT = { pattern: '0 * * * *', tz: 'UTC' };
export const PURGED_FAN = { displayName: 'Guest ----', ipHash: 'purged' };
// The race workspace is ours, not a visitor's, though its shows are not seeded ones.
const VISITORS = { isSeeded: false, slug: { not: RACE_SLUG } };
const SYSTEM = { actor: 'system', role: 'system' };

@Injectable()
export class PurgeJob {
  private readonly log = new Logger(PurgeJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly connect: ConnectService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async tick() {
    const now = this.clock.now();
    const cutoff = new Date(now.getTime() - DAY);
    const due = await this.prisma.workspace.findMany({
      where: { ...VISITORS, purgedAt: null, createdAt: { lte: cutoff } },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    let purged = 0;
    for (const { id } of due) {
      if (await this.attempt(`purge of ${id}`, () => this.purge(id, cutoff)))
        purged++;
    }
    const closed = await this.closeAccounts();
    // Orders keep pointing at the fan row, so the id stays and only what names a person goes.
    const { count: anonymised } = await this.prisma.fan.updateMany({
      where: {
        isBot: false,
        createdAt: { lte: cutoff },
        ipHash: { not: PURGED_FAN.ipHash },
      },
      data: PURGED_FAN,
    });
    return { purged, closed, anonymised };
  }

  // Orders, tickets and ledger rows stay: they are the money's record, and a payout still due
  // on a purged workspace goes out as usual.
  private purge(id: string, cutoff: Date) {
    const now = this.clock.now();
    return this.prisma.$transaction(async (tx) => {
      const ws = await tx.workspace.findUniqueOrThrow({ where: { id } });
      const name = `purged-ws-${id.slice(-4)}`;
      // Checked again inside the transaction, so a row that changed since the scan is skipped.
      const moved = await tx.workspace.updateMany({
        where: {
          id,
          ...VISITORS,
          purgedAt: null,
          createdAt: { lte: cutoff },
        },
        data: { name, purgedAt: now },
      });
      if (!moved.count) return false;
      const members = await tx.member.deleteMany({
        where: { workspaceId: id },
      });
      const invites = await tx.invite.deleteMany({
        where: { workspaceId: id },
      });
      const ours = { where: { workspaceId: id } };
      const scans = await tx.doorScan.deleteMany(ours);
      const devices = await tx.doorDevice.deleteMany(ours);
      const codes = await tx.doorCode.deleteMany(ours);
      const shows = await tx.show.updateMany({
        where: { workspaceId: id },
        data: { title: 'purged show' },
      });
      await this.audit.write(tx, {
        workspaceId: id,
        ...SYSTEM,
        action: 'workspace.purge',
        entity: 'workspace',
        entityId: id,
        before: { name: ws.name },
        after: {
          name,
          membersDeleted: members.count,
          invitesDeleted: invites.count,
          doorScansDeleted: scans.count,
          doorDevicesDeleted: devices.count,
          doorCodesDeleted: codes.count,
          showsRenamed: shows.count,
        },
      });
      return true;
    }, TX_OPTIONS);
  }

  // Outside any transaction: a Stripe call must not hold row locks. An account still owed
  // money stays open and is looked at again next run; a closed one drops out of the query.
  private async closeAccounts() {
    const open = await this.prisma.workspace.findMany({
      where: {
        isSeeded: false,
        purgedAt: { not: null },
        stripeAccountId: { not: null },
        accountStatus: { not: 'closed' },
      },
      select: { id: true },
      take: BATCH,
    });
    let closed = 0;
    for (const { id } of open) {
      const owed = await this.prisma.ledgerEntry.aggregate({
        where: { account: 'organizer_payable', workspaceId: id },
        _sum: { amountCents: true },
      });
      if ((owed._sum.amountCents ?? 0) !== 0) continue;
      if (await this.attempt(`close of ${id}`, () => this.connect.close(id)))
        closed++;
    }
    return closed;
  }

  // One workspace's failure must not hold up the rest; the next run retries it.
  private async attempt(what: string, fn: () => Promise<unknown>) {
    try {
      return (await fn()) !== false;
    } catch (e) {
      this.log.error(`${what}: ${(e as Error).message}`);
      return false;
    }
  }
}

@Injectable()
export class PurgeSchedule implements OnApplicationShutdown {
  private queue?: ReturnType<typeof makeQueue>;
  private worker?: ReturnType<typeof makeWorker>;

  constructor(private readonly job: PurgeJob) {}

  async start() {
    this.queue = makeQueue(QUEUES.purge);
    await this.queue.upsertJobScheduler('purge-tick', PURGE_REPEAT, {
      opts: KEEP_JOBS,
    });
    this.worker = makeWorker(QUEUES.purge, () => this.job.tick());
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
