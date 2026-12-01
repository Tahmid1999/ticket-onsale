import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { bootApi, flushRedis, resetDb } from './helpers';

describe('fan guests', () => {
  let app: INestApplication;
  let db: PrismaClient;

  beforeAll(async () => {
    await resetDb();
    await flushRedis();
    app = await bootApi();
    db = new PrismaClient();
  });

  afterAll(async () => {
    await db.$disconnect();
    await app.close();
  });

  const http = () => request(app.getHttpServer() as Server);

  it('creates a guest and sets a signed httpOnly cookie', async () => {
    const res = await http().post('/fans/me').expect(201);
    const body = res.body as { id: string; displayName: string };
    expect(body.displayName).toMatch(/^Guest \d{4}$/);

    const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
    expect(cookie).toMatch(/^to_fan=s%3A/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=86400');
    expect(cookie).not.toContain('Domain=');

    const fan = await db.fan.findUniqueOrThrow({ where: { id: body.id } });
    expect(fan.isBot).toBe(false);
    expect(fan.ipHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('marks the cookie Secure in production only', async () => {
    const dev = await http().post('/fans/me').expect(201);
    expect(String(dev.headers['set-cookie'])).not.toContain('Secure');
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const prod = await http().post('/fans/me').expect(201);
      expect(String(prod.headers['set-cookie'])).toContain('Secure');
    } finally {
      process.env.NODE_ENV = env;
    }
  });

  it('returns the same guest when the cookie comes back', async () => {
    const agent = request.agent(app.getHttpServer() as Server);
    const first = (await agent.post('/fans/me').expect(201)).body as {
      id: string;
    };
    const second = (await agent.post('/fans/me')).body as { id: string };
    expect(second.id).toBe(first.id);
  });

  it('refuses the 11th new guest from one IP in an hour', async () => {
    await flushRedis();
    for (let i = 0; i < 10; i++) await http().post('/fans/me').expect(201);
    await http().post('/fans/me').expect(429);
  });

  it('keys the guest limit on the forwarded client when the proxy is trusted', async () => {
    await flushRedis();
    process.env.TRUST_PROXY = '1';
    const proxied = await bootApi();
    delete process.env.TRUST_PROXY;
    try {
      const ipOf = async (forwarded: string) => {
        const res = await request(proxied.getHttpServer() as Server)
          .post('/fans/me')
          .set('x-forwarded-for', forwarded)
          .expect(201);
        const fan = await db.fan.findUniqueOrThrow({
          where: { id: (res.body as { id: string }).id },
        });
        return fan.ipHash;
      };
      expect(await ipOf('198.51.100.7')).not.toBe(await ipOf('198.51.100.8'));
      // Without the setting both would be the loopback address and hash the same.
      const plain = await http()
        .post('/fans/me')
        .set('x-forwarded-for', '198.51.100.7')
        .expect(201);
      const plainFan = await db.fan.findUniqueOrThrow({
        where: { id: (plain.body as { id: string }).id },
      });
      expect(plainFan.ipHash).not.toBe(await ipOf('198.51.100.7'));
    } finally {
      await proxied.close();
    }
  });
});
