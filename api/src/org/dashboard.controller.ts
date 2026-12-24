import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { DashboardService } from './dashboard.service';
import { OrgGuard } from './org.guard';
import { Roles, type OrgCtx } from './roles.decorator';

type OrgRequest = Request & { org: OrgCtx };

@Controller('org')
@UseGuards(OrgGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  // Open to every role, so it must never carry money; the statement does that.
  @Get('shows')
  shows() {
    return this.dashboard.shows();
  }

  @Get('shows/:id/summary')
  @Roles('owner', 'manager', 'box_office')
  summary(@Req() req: OrgRequest, @Param('id') id: string) {
    return this.dashboard.summary(req.org.workspaceId, id);
  }

  @Get('shows/:id/orders')
  @Roles('owner', 'manager', 'box_office')
  orders(@Param('id') id: string, @Query('cursor') cursor?: string) {
    return this.dashboard.orders(id, cursor);
  }

  @Get('audit')
  @Roles('owner', 'manager')
  audit(@Req() req: OrgRequest, @Query('cursor') cursor?: string) {
    return this.dashboard.audit(req.org.workspaceId, cursor);
  }

  @Get('statement')
  @Roles('owner', 'manager', 'box_office')
  statement() {
    return this.dashboard.statement();
  }
}
