import { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';

// Shared by main.ts and the e2e boot helper so both parse the signed fan cookie.
export function setupApp(app: INestApplication) {
  app.use(cookieParser(process.env.COOKIE_SECRET));
}
