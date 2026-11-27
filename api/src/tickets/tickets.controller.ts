import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { FanGuard, type FanRequest } from '../fans/fan.guard';
import { TicketsService } from './tickets.service';

@Controller('tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Get('public-key')
  publicKey() {
    return { publicKeyPem: this.tickets.publicKeyPem() };
  }

  @Get('mine')
  @UseGuards(FanGuard)
  mine(@Query('show') show: string | undefined, @Req() req: FanRequest) {
    if (!show) throw new BadRequestException({ error: 'show_required' });
    return this.tickets.mine(req.fanId, show);
  }
}
