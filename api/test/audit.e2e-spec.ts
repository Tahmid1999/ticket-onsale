import { INestApplication } from '@nestjs/common';
import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma.service';
import { bootApi, resetDb } from './helpers';

// PrismaService connects through DATABASE_URL, so every query here runs as to_app.
describe('audit log and slice 2 schema', () => {
  let app: INestApplication;
  let audit: AuditService;
  let prisma: PrismaService;
  let ws: string;

  beforeAll(async () => {
    await resetDb();
    app = await bootApi();
    audit = app.get(AuditService);
    prisma = app.get(PrismaService);
    ws = (
      await prisma.workspace.create({
        data: { slug: 'audit', name: 'Audit', isSeeded: false },
      })
    ).id;
  });

  afterAll(() => app.close());

  it('writes one row inside the caller transaction', async () => {
    await prisma.$transaction((tx) =>
      audit.write(tx, {
        workspaceId: ws,
        actor: 'member_1',
        role: 'owner',
        action: 'price.change',
        entity: 'Seat',
        entityId: 'seat_1',
        before: { priceCents: 4200 },
        after: { priceCents: 5000 },
      }),
    );
    const rows = await prisma.auditLog.findMany({ where: { workspaceId: ws } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor: 'member_1',
      action: 'price.change',
      before: { priceCents: 4200 },
      after: { priceCents: 5000 },
    });
  });

  it('is rolled back with the transaction it was written in', async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await audit.write(tx, {
          workspaceId: null,
          actor: 'admin',
          role: 'admin',
          action: 'workspace.purge',
          entity: 'Workspace',
          entityId: ws,
        });
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    expect(await prisma.auditLog.count({ where: { actor: 'admin' } })).toBe(0);
  });

  it('cannot be updated or deleted by the app role', async () => {
    await expect(
      prisma.$executeRaw`UPDATE "AuditLog" SET "actor" = 'someone'`,
    ).rejects.toThrow(/permission denied/);
    await expect(prisma.$executeRaw`DELETE FROM "AuditLog"`).rejects.toThrow(
      /permission denied/,
    );
  });

  it('hides the migrations table from the app role', async () => {
    await expect(
      prisma.$queryRaw`SELECT * FROM "_prisma_migrations"`,
    ).rejects.toThrow(/permission denied/);
  });

  it('allows one live ticket per seat, plus any revoked ones', async () => {
    const venue = await prisma.venue.create({
      data: { workspaceId: ws, template: 'club', name: 'Club' },
    });
    const show = await prisma.show.create({
      data: {
        workspaceId: ws,
        venueId: venue.id,
        title: 'Resale',
        startsAt: new Date('2027-01-01T20:00:00Z'),
        onSaleAt: new Date('2026-12-01T10:00:00Z'),
        mode: 'real',
        kind: 'onsale',
        admitPerSecond: 10,
        holdMs: 60_000,
        payingMs: 60_000,
        extendMs: 30_000,
      },
    });
    const seat = await prisma.seat.create({
      data: {
        showId: show.id,
        section: 'A',
        row: '1',
        number: 1,
        label: 'A-1-1',
        door: 1,
        priceCents: 4200,
      },
    });
    const fan = await prisma.fan.create({
      data: { displayName: 'Fan', ipHash: 'h', isBot: false },
    });
    const hold = await prisma.hold.create({
      data: {
        showId: show.id,
        fanId: fan.id,
        seatIds: [seat.id],
        provider: 'stub',
        status: 'sold',
      },
    });
    const order = await prisma.order.create({
      data: {
        workspaceId: ws,
        showId: show.id,
        fanId: fan.id,
        holdId: hold.id,
        totalCents: 4200,
        platformFeeCents: 168,
        payment: 'captured',
        isSimulated: true,
      },
    });
    const ticket = (revokedAt: Date | null) =>
      prisma.ticket.create({
        data: {
          orderId: order.id,
          seatId: seat.id,
          door: 1,
          payload: 'p',
          signature: 's',
          revokedAt,
        },
      });

    await ticket(new Date());
    await expect(ticket(null)).resolves.toBeDefined();
    await expect(ticket(null)).rejects.toMatchObject({ code: 'P2002' });
  });
});
