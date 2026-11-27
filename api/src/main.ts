import 'dotenv/config';
import { assertProductionEnv } from './env';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { setupApp } from './app.setup';

async function main() {
  assertProductionEnv();
  // rawBody: Stripe webhook signatures are computed over the exact bytes received.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  setupApp(app);
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 4130));
}

void main();
