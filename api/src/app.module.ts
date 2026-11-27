import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from './clock';
import { HealthController } from './health.controller';
import { PrismaService } from './prisma.service';
import { AppRedis, REDIS } from './redis';

@Module({
  controllers: [HealthController],
  providers: [
    PrismaService,
    { provide: REDIS, useClass: AppRedis },
    { provide: CLOCK, useClass: SystemClock },
  ],
  exports: [PrismaService, REDIS, CLOCK],
})
export class AppModule {}
