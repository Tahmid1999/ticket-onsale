/* eslint-disable @typescript-eslint/no-unsafe-member-access -- response bodies are read as loose JSON */
import { createHash, randomBytes } from 'node:crypto';
import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient, type Role } from '@prisma/client';
import { PrismaService } from '../src/prisma.service';
import { tenantContext } from '../src/tenancy/tenant-context';
import { bootApi, flushRedis, resetDb } from './helpers';

type Ws = { id: string; cookie: string; ownerId: string };
type Route = {
  name: string;
  method: 'get' | 'post' | 'patch' | 'delete';
  // Builds a path that points at a row of workspace `b`.
  path: (b: Ws, db: PrismaClient) => Promise<string>;
  body?: object;
};

// Every organizer route that takes an id. Each later task adds its routes here in the same commit.
export const ROUTE_TABLE: Route[] = [
  {
    name: 'change a member role',
    method: 'patch',
    path: (b) => Promise.resolve(`/org/members/${b.ownerId}`),
    body: { role: 'door' },
  },
  {
    name: 'change show prices',
    method: 'patch',
    path: async (b, db) => `/org/shows/${await showOf(b, db)}/prices`,
    body: { tiers: [{ fromCents: 3500, toCents: 100 }] },
  },
  {
    name: 'send bots',
    method: 'post',
    path: async (b, db) => `/org/shows/${await showOf(b, db)}/bots`,
  },
  {
    name: 'refund an order',
    method: 'post',
    path: async (b, db) => `/org/orders/${await orderOf(b, db)}/refund`,
  },
  {
    name: 'read the payout panel',
    method: 'get',
    path: async (b, db) => `/org/shows/${await showOf(b, db)}/payout`,
  },
  {
    name: 'read the show summary',
    method: 'get',
    path: async (b, db) => `/org/shows/${await showOf(b, db)}/summary`,
  },
  {
    name: 'list the show orders',
    method: 'get',
    path: async (b, db) => `/org/shows/${await showOf(b, db)}/orders`,
  },
  {
    name: 'make a door code',
    method: 'post',
    path: async (b, db) => `/org/shows/${await showOf(b, db)}/door-code`,
  },
  {
    name: 'read the door panel',
    method: 'get',
    path: async (b, db) => `/org/shows/${await showOf(b, db)}/doors`,
  },
  {
    name: 'read sample tickets',
    method: 'get',
    path: async (b, db) => `/org/shows/${await showOf(b, db)}/sample-tickets`,
  },
  {
    name: 'revoke a door device',
    method: 'post',
    path: async (b, db) => {
      const showId = await showOf(b, db);
      const device = await db.doorDevice.create({
        data: {
          workspaceId: b.id,
          showId,
          door: 1,
          label: 'B phone',
          tokenHash: showId,
        },
      });
      return `/org/shows/${showId}/devices/${device.id}/revoke`;
    },
  },
];

// A show in B's workspace, made straight in the database.
async function showOf(b: Ws, db: PrismaClient) {
  const venue = await db.venue.create({
    data: { workspaceId: b.id, template: 'club', name: 'B venue' },
  });
  const show = await db.show.create({
    data: {
      workspaceId: b.id,
      venueId: venue.id,
      title: 'B show',
      startsAt: new Date(Date.now() + 3_600_000),
      onSaleAt: new Date(),
      mode: 'real',
      kind: 'onsale',
      admitPerSecond: 50,
      holdMs: 60_000,
      payingMs: 60_000,
      extendMs: 0,
    },
  });
  return show.id;
}

// A captured order in B's workspace, made straight in the database.
async function orderOf(b: Ws, db: PrismaClient) {
  const showId = await showOf(b, db);
  const fan = await db.fan.create({
    data: { displayName: 'B fan', ipHash: 'x', isBot: false },
  });
  const hold = await db.hold.create({
    data: {
      showId,
      fanId: fan.id,
      seatIds: [],
      provider: 'stub',
      status: 'sold',
    },
  });
  const order = await db.order.create({
    data: {
      workspaceId: b.id,
      showId,
      fanId: fan.id,
      holdId: hold.id,
      totalCents: 3500,
      platformFeeCents: 140,
      payment: 'captured',
      chargeId: `ch_stub_tenancy_${hold.id}`,
      isSimulated: true,
    },
  });
  return order.id;
}

const sha = (t: string) => createHash('sha256').update(t).digest('hex');

describe('tenant scoping', () => {
  let app: INestApplication;
  let db: PrismaClient;
  let prisma: PrismaService;
  let a: Ws;
  let b: Ws;
  const http = () => request(app.getHttpServer() as Server);

  async function workspace(slug: string): Promise<Ws> {
    const id = (
      await db.workspace.create({ data: { slug, name: slug, isSeeded: false } })
    ).id;
    const token = randomBytes(32).toString('base64url');
    const role: Role = 'owner';
    await db.invite.create({
      data: {
        workspaceId: id,
        role,
        tokenHash: sha(token),
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    const res = await http().post('/org/join').send({ token }).expect(201);
    const cookie = String(
      (res.headers['set-cookie'] as unknown as string[])[0],
    ).split(';')[0];
    return { id, cookie, ownerId: res.body.memberId as string };
  }

  // Row counts of every table a route could touch, so a refused call is proven to change nothing.
  async function snapshot() {
    const [members, owners, audits, invites, refunds, ledger, codes, dropped] =
      await Promise.all([
        db.member.count(),
        db.member.count({ where: { role: 'owner' } }),
        db.auditLog.count(),
        db.invite.count(),
        db.order.count({ where: { refundState: { not: 'none' } } }),
        db.ledgerEntry.count(),
        db.doorCode.count(),
        db.doorDevice.count({ where: { revokedAt: { not: null } } }),
      ]);
    return {
      members,
      owners,
      audits,
      invites,
      refunds,
      ledger,
      codes,
      dropped,
    };
  }

  beforeAll(async () => {
    await resetDb();
    await flushRedis();
    app = await bootApi();
    db = new PrismaClient();
    prisma = app.get(PrismaService);
    a = await workspace('tenant-a');
    b = await workspace('tenant-b');
  });

  afterAll(async () => {
    await db.$disconnect();
    await app.close();
  });

  it.each(ROUTE_TABLE.map((r) => [r.name, r] as const))(
    "A's cookie on B's row is 404 and changes nothing: %s",
    async (_name, route) => {
      const before = await snapshot();
      const path = await route.path(b, db);
      const req = http()[route.method](path).set('Cookie', a.cookie);
      await (route.body ? req.send(route.body) : req).expect(404);
      expect(await snapshot()).toEqual(before);
    },
  );

  // This route takes no id to point at B, so it is asked for B's workspace instead.
  it("the show list holds A's shows only, whatever the query asks for", async () => {
    const mine = await showOf(a, db);
    await showOf(b, db);
    const res = await http()
      .get(`/org/shows?ws=${b.id}`)
      .set('Cookie', a.cookie)
      .expect(200);
    const { shows } = res.body as { shows: { id: string }[] };
    expect(shows.map((s) => s.id)).toEqual([mine]);
  });

  it('forTenant() outside a tenant context throws no_tenant', async () => {
    await expect(prisma.forTenant().member.findMany()).rejects.toThrow(
      /no_tenant/,
    );
  });

  it("inside A's context reads see only A's rows", async () => {
    const t = prisma.forTenant();
    const rows = await tenantContext.run({ workspaceId: a.id }, () =>
      t.member.findMany(),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((m) => m.workspaceId === a.id)).toBe(true);
    const n = await tenantContext.run({ workspaceId: a.id }, () =>
      t.member.count(),
    );
    expect(n).toBe(rows.length);
    const foreign = await tenantContext.run({ workspaceId: a.id }, () =>
      t.member.findUnique({ where: { id: b.ownerId } }),
    );
    expect(foreign).toBeNull();
  });

  it("inside A's context writes cannot reach B's rows", async () => {
    const t = prisma.forTenant();
    const res = await tenantContext.run({ workspaceId: a.id }, () =>
      t.member.updateMany({
        where: { id: b.ownerId },
        data: { label: 'taken' },
      }),
    );
    expect(res.count).toBe(0);
    expect(
      (await db.member.findUniqueOrThrow({ where: { id: b.ownerId } })).label,
    ).not.toBe('taken');
  });
});
