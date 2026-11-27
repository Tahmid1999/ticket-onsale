import type { Request } from 'express';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AdmissionGuard } from '../queue/admission.guard';
import { fanIdFrom } from '../fans/fan-cookie';
import { FanGuard, type FanRequest } from '../fans/fan.guard';
import { FansService } from '../fans/fans.service';
import { HoldsService } from './holds.service';

@Controller()
export class HoldsController {
  constructor(
    private readonly holds: HoldsService,
    private readonly fans: FansService,
  ) {}

  @Post('shows/:id/holds')
  @UseGuards(AdmissionGuard)
  async take(
    @Param('id') showId: string,
    @Body() body: { seatIds?: unknown },
    @Req() req: Request,
  ) {
    const ids = body?.seatIds;
    if (!Array.isArray(ids) || ids.some((s) => typeof s !== 'string')) {
      throw new BadRequestException({ error: 'bad_seats' });
    }
    // The admission guard has already matched the pass to this cookie.
    const fan = await this.fans.find(fanIdFrom(req)!);
    if (!fan) throw new NotFoundException();
    // Bots always pay with the stub; humans use whatever the deployment configures.
    const provider =
      fan.isBot || process.env.PAY_PROVIDER_FOR_HUMANS === 'stub'
        ? 'stub'
        : 'stripe';
    return this.holds.take(showId, fan.id, ids as string[], provider);
  }

  @Get('holds/mine')
  @UseGuards(FanGuard)
  mine(@Query('show') show: string, @Req() req: FanRequest) {
    return this.holds.mine(show, req.fanId);
  }

  @Delete('holds/:id')
  @HttpCode(204)
  @UseGuards(FanGuard)
  release(@Param('id') id: string, @Req() req: FanRequest) {
    return this.holds.release(id, req.fanId);
  }
}
