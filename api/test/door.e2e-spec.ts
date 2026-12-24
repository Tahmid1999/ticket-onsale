/* eslint-disable @typescript-eslint/no-unsafe-member-access -- response bodies are read as loose JSON */
import type { Show } from '@prisma/client';
import { verifyTicket } from '../src/tickets/signing';
import { DoorWorld, sha } from './door-world';
import { flushRedis } from './helpers';

const HOUR = 3_600_000;

describe('joining a door and reading its manifest', () => {
  const w = new DoorWorld();
  let show: Show;
  let owner: string;

  const newCode = async (cookie = owner, id = show.id) =>
    (
      await w
        .http()
        .post(`/org/shows/${id}/door-code`)
        .set('Cookie', cookie)
        .expect(201)
    ).body as { code: string; expiresAt: string };
  const lookup = (code: unknown) =>
    w.http().post('/door/lookup').send({ code });
  const join = (body: object) => w.http().post('/door/join').send(body);

  beforeAll(async () => {
    await w.start();
    show = await w.show();
    owner = await w.cookie(show.workspaceId, 'owner');
  }, 30_000);

  // Every lookup and join counts against one address here.
  beforeEach(() => flushRedis());

  afterAll(() => w.stop());

  it('a code finds the show and its doors, and joins several phones', async () => {
    const { code, expiresAt } = await newCode();
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(expiresAt).toBe(
      new Date(w.clock.now().getTime() + 24 * HOUR).toISOString(),
    );
    const found = await lookup(code).expect(200);
    expect(found.body).toEqual({
      show: {
        id: show.id,
        title: show.title,
        startsAt: show.startsAt.toISOString(),
      },
      workspace: { name: 'door-ws-0' },
      doors: [1, 2, 3],
    });
    const one = await join({ code, door: 2, label: ' Main gate ' }).expect(201);
    expect(one.body).toMatchObject({ show: { id: show.id }, door: 2 });
    const two = await join({ code, door: 1 }).expect(201);
    expect(two.body.token).not.toBe(one.body.token);

    const device = await w.db.doorDevice.findUniqueOrThrow({
      where: { id: one.body.deviceId as string },
    });
    expect(device).toMatchObject({
      workspaceId: show.workspaceId,
      showId: show.id,
      door: 2,
      label: 'Main gate',
      tokenHash: sha(one.body.token as string),
    });
    const stored = await w.db.doorCode.findFirstOrThrow();
    expect(JSON.stringify(stored)).not.toContain(code);
    expect(JSON.stringify(device)).not.toContain(one.body.token);
    await w
      .manifest({ id: device.id, token: one.body.token as string })
      .expect(200);
  });

  it('takes a code typed in lower case with spaces', async () => {
    const { code } = await newCode();
    const typed = ` ${code.slice(0, 4)} ${code.slice(4)}`.toLowerCase();
    await lookup(typed).expect(200);
  });

  it('refuses a wrong, malformed or expired code', async () => {
    for (const code of ['AAAAAAAA', '', undefined, { a: 1 }]) {
      const res = await lookup(code).expect(404);
      expect(res.body.code).toBe('bad_code');
    }
    const { code } = await newCode();
    w.clock.advance(24 * HOUR);
    expect((await lookup(code).expect(404)).body.code).toBe('bad_code');
    expect((await join({ code, door: 1 }).expect(404)).body.code).toBe(
      'bad_code',
    );
    owner = await w.cookie(show.workspaceId, 'owner');
  });

  it('refuses a door the show does not have', async () => {
    const { code } = await newCode();
    for (const door of [9, '1', 1.5, undefined]) {
      const res = await join({ code, door }).expect(400);
      expect(res.body.code).toBe('bad_door');
    }
  });

  it('lets one address try ten times in ten minutes, lookups and joins together', async () => {
    const { code } = await newCode();
    for (let i = 0; i < 5; i++) {
      await lookup('AAAAAAAA').expect(404);
      await join({ code, door: 1 }).expect(201);
    }
    expect((await lookup(code).expect(429)).body.code).toBe('slow_down');
    expect((await join({ code, door: 1 }).expect(429)).body.code).toBe(
      'slow_down',
    );
  });
});

describe('the manifest, the device token and the roles', () => {
  const w = new DoorWorld();
  let show: Show;
  const ids = (list: { id: string }[]) => list.map((t) => t.id).sort();

  beforeAll(async () => {
    await w.start();
    show = await w.show();
  }, 30_000);

  afterAll(() => w.stop());

  it("holds the door's own live tickets and the whole show's refunds", async () => {
    const [a, b] = await w.sell(show.id, ['L-1-01', 'L-1-02']);
    const [other] = await w.sell(show.id, ['C-1-01']);
    const [gone] = await w.sell(show.id, ['C-1-02']);
    await w.revoke(gone.id);
    const elsewhere = await w.show();
    await w.sell(elsewhere.id, ['L-1-01']);

    const phone = await w.phone(show.id, 1);
    const res = await w.manifest(phone).expect(200);
    const body = res.body as Record<string, unknown>;
    expect(body).toMatchObject({
      show: { id: show.id, title: show.title },
      door: 1,
      revoked: [gone.id],
      admitted: [],
    });
    expect(ids(body.tickets as { id: string }[])).toEqual(ids([a, b]));
    expect(body.tickets).toContainEqual({ id: a.id, seat: 'L-1-01' });
    expect(
      verifyTicket(
        `${other.payload}.${other.signature}`,
        body.publicKeyPem as string,
      ),
    ).toMatchObject({ t: other.id, s: show.id, d: 2 });
  });

  it('lists who other phones let in, at any door, and moves the version', async () => {
    const [t] = await w.sell(show.id, ['R-1-01']);
    const here = await w.phone(show.id, 3);
    const there = await w.phone(show.id, 1);
    const before = await w.manifest(here).expect(200);
    const at = w.clock.now();
    w.clock.advance(1000);
    const sent = await w
      .batch(there, [{ seq: 1, ticketId: t.id, at, override: true }])
      .expect(200);
    const after = await w.manifest(here).expect(200);
    expect(after.body.admitted).toEqual([
      { ticketId: t.id, at: at.toISOString(), door: 1 },
    ]);
    expect(after.body.version).not.toBe(before.body.version);
    const same = await w.manifest(there).expect(200);
    expect(same.body.version).toBe(sent.body.version);
  });

  it('moves the version on a sale at this door and on a refund at any door', async () => {
    const phone = await w.phone(show.id, 1);
    const version = async () =>
      (await w.manifest(phone).expect(200)).body.version as string;
    const first = await version();
    expect(await version()).toBe(first);
    const [t] = await w.sell(show.id, ['C-2-01']);
    expect(await version()).toBe(first);
    await w.sell(show.id, ['L-2-01']);
    const sold = await version();
    expect(sold).not.toBe(first);
    await w.revoke(t.id);
    expect(await version()).not.toBe(sold);
  });

  it('moves the version when a failed capture takes one ticket and a sale adds one', async () => {
    const phone = await w.phone(show.id, 3);
    const [t] = await w.sell(show.id, ['R-2-01']);
    const before = await w.manifest(phone).expect(200);
    await w.db.ticket.delete({ where: { id: t.id } });
    await w.sell(show.id, ['R-2-02']);
    const after = await w.manifest(phone).expect(200);
    expect(after.body.version).not.toBe(before.body.version);
  });

  it('refuses a missing, unknown or revoked token and a purged workspace', async () => {
    const refused = async (token: string) => {
      const phone = { id: '', token };
      const read = await w.manifest(phone).expect(401);
      expect(read.body.code).toBe('device_revoked');
      const sent = await w.batch(phone, []).expect(401);
      expect(sent.body.code).toBe('device_revoked');
    };
    await w.http().get('/door/manifest').expect(401);
    await refused('nope');

    const org = await w.cookie(show.workspaceId, 'manager');
    const phone = await w.phone(show.id, 1);
    await w.manifest(phone).expect(200);
    const path = `/org/shows/${show.id}/devices/${phone.id}/revoke`;
    await w.http().post(path).set('Cookie', org).expect(204);
    await w.http().post(path).set('Cookie', org).expect(204);
    await refused(phone.token);

    const doomed = await w.show();
    const orphan = await w.phone(doomed.id, 1);
    await w.db.workspace.update({
      where: { id: doomed.workspaceId },
      data: { purgedAt: w.clock.now() },
    });
    await refused(orphan.token);
  });
});

describe('who may use the door routes', () => {
  const w = new DoorWorld();
  let show: Show;

  beforeAll(async () => {
    process.env.DOOR_ORIGIN =
      'https://door.example.com, https://scan.example.com';
    await w.start();
    show = await w.show();
  }, 30_000);

  afterAll(async () => {
    delete process.env.DOOR_ORIGIN;
    await w.stop();
  });

  it.each([
    ['owner', 201, 200, 204],
    ['manager', 201, 200, 204],
    ['door', 201, 200, 403],
    ['box_office', 403, 403, 403],
  ] as const)(
    '%s: code %i, panel %i, revoke %i',
    async (role, code, panel, revoke) => {
      const cookie = await w.cookie(show.workspaceId, role);
      const phone = await w.phone(show.id, 1);
      const path = `/org/shows/${show.id}`;
      const call = (method: 'get' | 'post', to: string) =>
        w.http()[method](`${path}${to}`).set('Cookie', cookie);
      await call('post', '/door-code').expect(code);
      await call('get', '/doors').expect(panel);
      await call('get', '/sample-tickets').expect(200);
      await call('post', `/devices/${phone.id}/revoke`).expect(revoke);
      const row = await w.db.doorDevice.findUniqueOrThrow({
        where: { id: phone.id },
      });
      expect(row.revokedAt !== null).toBe(revoke === 204);
    },
  );

  it('needs an org cookie, and a device token is not one', async () => {
    const phone = await w.phone(show.id, 1);
    await w
      .http()
      .post(`/org/shows/${show.id}/door-code`)
      .set('Authorization', `Bearer ${phone.token}`)
      .expect(401);
  });

  it('answers a preflight from the scanner origin with the Authorization header', async () => {
    const res = await w
      .http()
      .options('/door/batch')
      .set('Origin', 'https://door.example.com')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type')
      .expect(204);
    expect(res.headers['access-control-allow-origin']).toBe(
      'https://door.example.com',
    );
    expect(res.headers['access-control-allow-headers']).toContain(
      'authorization',
    );
  });
});
