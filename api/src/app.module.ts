import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from './clock';
import { HealthController } from './health.controller';
import { ShowsController } from './shows/shows.controller';
import { ShowsService } from './shows/shows.service';
import { PrismaService } from './prisma.service';
import { AppRedis, REDIS } from './redis';

@Module({
  controllers: [HealthController, ShowsController],
  providers: [
    PrismaService,
    ShowsService,
    { provide: REDIS, useClass: AppRedis },
    { provide: CLOCK, useClass: SystemClock },
  ],
  exports: [PrismaService, ShowsService, REDIS, CLOCK],
})
export class AppModule {}
