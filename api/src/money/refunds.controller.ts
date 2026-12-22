import { Controller, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { OrgGuard } from '../org/org.guard';
import { Roles, type OrgCtx } from '../org/roles.decorator';
import { RefundsService } from './refunds.service';

type OrgRequest = Request & { org: OrgCtx };

@Controller('org')
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  // 200 when the refund is booked, 202 when the provider's answer was lost and the
  // repair job will finish it.
  @Post('orders/:id/refund')
  @UseGuards(OrgGuard)
  @Roles('owner', 'manager')
  async refund(
    @Req() req: OrgRequest,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.refunds.refund(req.org, id);
    res.status(out.refundState === 'done' ? 200 : 202);
    return out;
  }
}
