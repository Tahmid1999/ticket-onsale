import { INestApplication } from '@nestjs/common';
import type { Express } from 'express';
import cookieParser from 'cookie-parser';
import { frameAncestors } from './csp';
import { RedisIoAdapter } from './live/redis-io.adapter';

export const DEV_WEB_ORIGIN = 'http://localhost:3150';

// Shared by main.ts and the e2e boot helper so both parse the signed fan cookie and
// serve sockets the same way. HTTP and socket CORS read this one list.
export function setupApp(app: INestApplication) {
  const origins = [
    process.env.WEB_ORIGIN,
    DEV_WEB_ORIGIN,
    ...(process.env.DOOR_ORIGIN ?? '').split(',').map((o) => o.trim()),
  ].filter((o): o is string => !!o);
  // Behind Caddy every request arrives from the proxy; one hop means req.ip is the client
  // Caddy saw, which the guest and admin-login limits key on. Never set without the proxy,
  // or anyone could pick their own IP with a header.
  if (process.env.TRUST_PROXY === '1') {
    (app.getHttpAdapter().getInstance() as Express).set('trust proxy', 1);
  }
  app.use(frameAncestors);
  app.use(cookieParser(process.env.COOKIE_SECRET));
  app.enableCors({ origin: origins, credentials: true });
  app.useWebSocketAdapter(new RedisIoAdapter(app, origins));
}
