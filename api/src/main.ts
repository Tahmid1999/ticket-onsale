import 'dotenv/config';
import { assertProductionEnv } from './env';
import type { Server } from 'node:http';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { setupApp } from './app.setup';
import { listen } from './listen';

async function main() {
  assertProductionEnv();
  // rawBody: Stripe webhook signatures are computed over the exact bytes received.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  setupApp(app);
  app.enableShutdownHooks();
  await app.init();
  await listen(app.getHttpServer() as Server, Number(process.env.PORT ?? 4130));
}

void main();
