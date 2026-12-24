import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Ip,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import Redis from 'ioredis';
import { limit } from '../limits';
import { REDIS } from '../redis';
import { DoorBatchService } from './door-batch.service';
import { DoorGuard, type DoorRequest } from './door.guard';
import { DoorService, slowDown } from './door.service';

// Called by the scanner app from its own origin: a code or a bearer token, never a cookie.
@Controller('door')
export class DoorController {
  constructor(
    private readonly door: DoorService,
    private readonly batches: DoorBatchService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Post('lookup')
  @HttpCode(200)
  lookup(@Ip() ip: string, @Body() body: { code?: unknown } = {}) {
    return this.door.lookup(ip, body.code);
  }

  @Post('join')
  join(
    @Ip() ip: string,
    @Body() body: { code?: unknown; door?: unknown; label?: unknown } = {},
  ) {
    return this.door.join(ip, body);
  }

  @Get('manifest')
  @UseGuards(DoorGuard)
  manifest(@Req() req: DoorRequest) {
    return this.door.manifest(req.door);
  }

  @Post('batch')
  @HttpCode(200)
  @UseGuards(DoorGuard)
  async batch(
    @Req() req: DoorRequest,
    @Body() body: Record<string, unknown> = {},
  ) {
    if (!(await limit(this.redis, `door:batch:${req.door.id}`, 5, 1000))) {
      throw slowDown();
    }
    return this.batches.apply(req.door, body);
  }
}
