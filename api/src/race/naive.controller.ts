import {
  BadRequestException,
  Body,
  Controller,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { fanIdFrom } from '../fans/fan-cookie';
import { FanGuard, type FanRequest } from '../fans/fan.guard';
import { AdmissionGuard } from '../queue/admission.guard';
import { NaiveService } from './naive.service';

// Same front door as the real store (admission pass, fan cookie); only the store behind differs.
@Controller('naive')
export class NaiveController {
  constructor(private readonly naive: NaiveService) {}

  @Post('shows/:id/holds')
  @UseGuards(AdmissionGuard)
  hold(
    @Param('id') showId: string,
    @Body() body: { seatIds?: unknown },
    @Req() req: Request,
  ) {
    const ids = body?.seatIds;
    if (!Array.isArray(ids) || ids.some((s) => typeof s !== 'string')) {
      throw new BadRequestException({ error: 'bad_seats' });
    }
    return this.naive.hold(showId, fanIdFrom(req)!, ids as string[]);
  }

  @Post('holds/:id/pay')
  @UseGuards(FanGuard)
  pay(@Param('id') id: string, @Req() req: FanRequest) {
    return this.naive.pay(id, req.fanId);
  }
}
