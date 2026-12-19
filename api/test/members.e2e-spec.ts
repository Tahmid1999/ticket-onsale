/* eslint-disable @typescript-eslint/no-unsafe-member-access -- response bodies are read as loose JSON */
import { createHash, randomBytes } from 'node:crypto';
import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient, type Role } from '@prisma/client';
import { bootApi, flushRedis, resetDb } from './helpers';

const HOUR = 3_600_000;
const sha = (t: string) => createHash('sha256').update(t).digest('hex');

describe('organizer members, roles and view-as', () => {
  let app: INestApplication;
  let db: PrismaClient;
  let wsId: string;
  let owner: string; // cookie
  let ownerId: string;

  const http = () => request(app.getHttpServer() as Server);
  const cookieOf = (res: request.Response) =>
    String((res.headers['set-cookie'] as unknown as string[])[0]).split(';')[0];
  async function invite(
    ws: string,
    role: Role,
    expiresInMs = HOUR,
    usedAt?: Date,
  ) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + expiresInMs);
    await db.invite.create({
      data: { workspaceId: ws, role, tokenHash: sha(token), expiresAt, usedAt },
    });
    return token;
  }
  const join = (token: string) => http().post('/org/join').send({ token });
  const audits = (action: string) =>
    db.auditLog.count({ where: { workspaceId: wsId, action } });

  beforeAll(async () => {
    await resetDb();
    await flushRedis();
    app = await bootApi();
    db = new PrismaClient();
    wsId = (
      await db.workspace.create({
        data: { slug: 'members-ws', name: 'Members', isSeeded: false },
      })
    ).id;
    const res = await join(await invite(wsId, 'owner')).expect(201);
    owner = cookieOf(res);
    ownerId = res.body.memberId as string;
  });

  afterAll(async () => {
    await db.$disconnect();
    await app.close();
  });

  it('join sets a signed httpOnly to_org cookie and writes member.join', async () => {
    const res = await join(await invite(wsId, 'door')).expect(201);
    expect(res.body).toMatchObject({ workspaceId: wsId, role: 'door' });
    const raw = String((res.headers['set-cookie'] as unknown as string[])[0]);
    expect(raw).toMatch(/^to_org=s%3A/);
    expect(raw).toContain('HttpOnly');
    expect(await audits('member.join')).toBe(2);
  });

  it('refuses a used or expired invite with 410 invite_gone', async () => {
    const used = await invite(wsId, 'manager', HOUR, new Date());
    expect((await join(used).expect(410)).body.code).toBe('invite_gone');
    const expired = await invite(wsId, 'manager', -1000);
    expect((await join(expired).expect(410)).body.code).toBe('invite_gone');
    const once = await invite(wsId, 'manager');
    await join(once).expect(201);
    expect((await join(once).expect(410)).body.code).toBe('invite_gone');
  });

  it('needs a cookie', async () => {
    await http().get('/org/me').expect(401);
    await http().get('/org/me').set('Cookie', 'to_org=forged').expect(401);
  });

  it('owner invite url joins as the given role; bad role is 400', async () => {
    const res = await http()
      .post('/org/invites')
      .set('Cookie', owner)
      .send({ role: 'manager' })
      .expect(201);
    const token = new URL(String(res.body.url)).searchParams.get('t')!;
    expect(String(res.body.url)).toContain('/en/org/join?t=');
    expect((await join(token).expect(201)).body.role).toBe('manager');
    await http()
      .post('/org/invites')
      .set('Cookie', owner)
      .send({ role: 'king' })
      .expect(400);
  });

  it('view-as box_office lowers the role the API enforces, and switches back', async () => {
    const v = await http()
      .post('/org/view-as')
      .set('Cookie', owner)
      .send({ role: 'box_office' })
      .expect(201);
    expect(v.body.effectiveRole).toBe('box_office');
    const viewing = cookieOf(v);
    const me = await http().get('/org/me').set('Cookie', viewing).expect(200);
    expect(me.body).toMatchObject({
      role: 'owner',
      effectiveRole: 'box_office',
      viewAs: 'box_office',
    });
    const r = await http()
      .post('/org/invites')
      .set('Cookie', viewing)
      .send({ role: 'door' })
      .expect(403);
    expect(r.body.code).toBe('role_forbidden');
    const back = await http()
      .post('/org/view-as')
      .set('Cookie', viewing)
      .send({ role: null })
      .expect(201);
    expect(back.body.effectiveRole).toBe('owner');
    await http()
      .post('/org/invites')
      .set('Cookie', cookieOf(back))
      .send({ role: 'door' })
      .expect(201);
    expect(await audits('view_as')).toBe(2);
  });

  it('the owner lists the workspace members newest first; a manager gets 403', async () => {
    const res = await http()
      .get('/org/members')
      .set('Cookie', owner)
      .expect(200);
    const list = res.body as { id: string; role: string; joinedAt: string }[];
    expect(list.length).toBeGreaterThan(1);
    expect(list.some((m) => m.id === ownerId && m.role === 'owner')).toBe(true);
    const times = list.map((m) => Date.parse(m.joinedAt));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    const m = cookieOf(await join(await invite(wsId, 'manager')).expect(201));
    await http().get('/org/members').set('Cookie', m).expect(403);
  });

  it('a manager cannot view-as or invite', async () => {
    const m = cookieOf(await join(await invite(wsId, 'manager')).expect(201));
    expect(
      (
        await http()
          .post('/org/view-as')
          .set('Cookie', m)
          .send({ role: 'door' })
          .expect(403)
      ).body.code,
    ).toBe('role_forbidden');
    await http()
      .post('/org/invites')
      .set('Cookie', m)
      .send({ role: 'door' })
      .expect(403);
  });

  it('cannot demote the last owner; each role change writes one audit row', async () => {
    const r = await http()
      .patch(`/org/members/${ownerId}`)
      .set('Cookie', owner)
      .send({ role: 'manager' })
      .expect(409);
    expect(r.body.code).toBe('last_owner');
    expect(await audits('role.change')).toBe(0);
    const second = (await join(await invite(wsId, 'manager')).expect(201)).body
      .memberId as string;
    await http()
      .patch(`/org/members/${second}`)
      .set('Cookie', owner)
      .send({ role: 'owner' })
      .expect(200);
    expect(await audits('role.change')).toBe(1);
    await http()
      .patch(`/org/members/${ownerId}`)
      .set('Cookie', owner)
      .send({ role: 'manager' })
      .expect(200);
    expect(await audits('role.change')).toBe(2);
    const row = await db.auditLog.findFirstOrThrow({
      where: { action: 'role.change', entityId: ownerId },
    });
    expect(row).toMatchObject({
      before: { role: 'owner' },
      after: { role: 'manager' },
    });
  });

  it('a member id from another workspace is 404; a purged workspace is 401', async () => {
    const other = (
      await db.workspace.create({
        data: { slug: 'other-ws', name: 'Other', isSeeded: false },
      })
    ).id;
    const res = await join(await invite(other, 'owner')).expect(201);
    const otherOwner = cookieOf(res);
    const promoted = await db.member.findFirstOrThrow({
      where: { workspaceId: wsId, role: 'owner' },
    });
    await http()
      .patch(`/org/members/${promoted.id}`)
      .set('Cookie', otherOwner)
      .send({ role: 'door' })
      .expect(404);
    await db.workspace.update({
      where: { id: other },
      data: { purgedAt: new Date() },
    });
    await http().get('/org/me').set('Cookie', otherOwner).expect(401);
  });
});
