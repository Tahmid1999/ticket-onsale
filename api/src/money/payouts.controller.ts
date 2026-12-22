import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { OrgGuard } from '../org/org.guard';
import { Roles } from '../org/roles.decorator';
import { PayoutsService } from './payouts.service';

@Controller('org')
export class PayoutsController {
  constructor(private readonly payouts: PayoutsService) {}

  @Get('shows/:id/payout')
  @UseGuards(OrgGuard)
  @Roles('owner', 'manager')
  panel(@Param('id') id: string) {
    return this.payouts.panel(id);
  }
}
