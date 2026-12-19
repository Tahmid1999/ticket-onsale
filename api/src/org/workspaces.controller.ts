import {
  Body,
  Controller,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CLOCK, type Clock } from '../clock';
import { orgCookieValue, setOrgCookie } from './org-cookie';
import { OrgGuard } from './org.guard';
import { Roles, type OrgCtx } from './roles.decorator';
import { WorkspacesService } from './workspaces.service';

type OrgRequest = Request & { org: OrgCtx };

@Controller('org')
export class WorkspacesController {
  constructor(
    private readonly workspaces: WorkspacesService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  @Post('workspaces')
  async create(
    @Req() req: Request,
    @Body() body: { template?: unknown; title?: unknown; startsAt?: unknown },
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.workspaces.create(req.ip ?? '', body);
    setOrgCookie(res, orgCookieValue(out.memberId, this.clock));
    return out;
  }

  @Patch('shows/:id/prices')
  @UseGuards(OrgGuard)
  @Roles('owner', 'manager')
  prices(
    @Req() req: OrgRequest,
    @Param('id') id: string,
    @Body() body: { tiers?: unknown },
  ) {
    return this.workspaces.changePrices(req.org, id, body?.tiers);
  }

  @Post('shows/:id/bots')
  @UseGuards(OrgGuard)
  @Roles('owner', 'manager')
  bots(@Req() req: OrgRequest, @Param('id') id: string) {
    return this.workspaces.sendBots(req.org, id);
  }
}
