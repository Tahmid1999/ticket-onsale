import { Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { FanGuard, type FanRequest } from '../fans/fan.guard';
import { QueueService } from './queue.service';

@Controller('queue')
@UseGuards(FanGuard)
export class QueueController {
  constructor(private readonly queue: QueueService) {}

  @Post(':showId/join')
  join(@Param('showId') showId: string, @Req() req: FanRequest) {
    return this.queue.join(showId, req.fanId);
  }

  @Get(':showId/me')
  me(@Param('showId') showId: string, @Req() req: FanRequest) {
    return this.queue.me(showId, req.fanId);
  }
}
