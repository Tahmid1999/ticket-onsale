import {
  Body,
  Controller,
  ForbiddenException,
  Get,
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
import { MembersService, parseRole } from './members.service';
import { orgCookieValue, setOrgCookie } from './org-cookie';
import { OrgGuard } from './org.guard';
import { Roles, type OrgCtx } from './roles.decorator';

type OrgRequest = Request & { org: OrgCtx };

@Controller('org')
export class MembersController {
  constructor(
    private readonly members: MembersService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  @Post('invites')
  @UseGuards(OrgGuard)
  @Roles('owner')
  invite(@Req() req: OrgRequest, @Body() body: { role?: unknown }) {
    return this.members.createInvite(req.org, parseRole(body?.role));
  }

  @Post('join')
  async join(
    @Body() body: { token?: unknown },
    @Res({ passthrough: true }) res: Response,
  ) {
    const m = await this.members.join(body?.token);
    setOrgCookie(res, orgCookieValue(m.id, this.clock));
    return { memberId: m.id, workspaceId: m.workspaceId, role: m.role };
  }

  @Patch('members/:id')
  @UseGuards(OrgGuard)
  @Roles('owner')
  change(
    @Req() req: OrgRequest,
    @Param('id') id: string,
    @Body() body: { role?: unknown },
  ) {
    return this.members.changeRole(req.org, id, parseRole(body?.role));
  }

  @Post('view-as')
  @UseGuards(OrgGuard)
  async viewAs(
    @Req() req: OrgRequest,
    @Body() body: { role?: unknown },
    @Res({ passthrough: true }) res: Response,
  ) {
    // The actual role decides, so an owner viewing as box office can switch back.
    if (req.org.role !== 'owner' || req.org.isAdmin) {
      throw new ForbiddenException({ code: 'role_forbidden' });
    }
    const viewAs = body?.role == null ? null : parseRole(body.role);
    const out = await this.members.viewAs(req.org, viewAs);
    setOrgCookie(res, orgCookieValue(req.org.memberId, this.clock, viewAs));
    return out;
  }

  @Get('members')
  @UseGuards(OrgGuard)
  @Roles('owner')
  list() {
    return this.members.list();
  }

  @Get('me')
  @UseGuards(OrgGuard)
  me(@Req() req: OrgRequest) {
    const { memberId, workspaceId, role, effectiveRole, viewAs } = req.org;
    return { memberId, workspaceId, role, effectiveRole, viewAs };
  }
}
