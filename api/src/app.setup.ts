import { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { frameAncestors } from './csp';
import { RedisIoAdapter } from './live/redis-io.adapter';

export const DEV_WEB_ORIGIN = 'http://localhost:3150';

// Shared by main.ts and the e2e boot helper so both parse the signed fan cookie and
// serve sockets the same way. HTTP and socket CORS read this one list.
export function setupApp(app: INestApplication) {
  const origins = [process.env.WEB_ORIGIN, DEV_WEB_ORIGIN].filter(
    (o): o is string => !!o,
  );
  app.use(frameAncestors);
  app.use(cookieParser(process.env.COOKIE_SECRET));
  app.enableCors({ origin: origins, credentials: true });
  app.useWebSocketAdapter(new RedisIoAdapter(app, origins));
}
