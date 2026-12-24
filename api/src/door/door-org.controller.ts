import {
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { OrgGuard } from '../org/org.guard';
import { Roles, type OrgCtx } from '../org/roles.decorator';
import { DoorPanelService } from './door-panel.service';
import { DoorService } from './door.service';

type OrgRequest = Request & { org: OrgCtx };

@Controller('org/shows/:id')
@UseGuards(OrgGuard)
export class DoorOrgController {
  constructor(
    private readonly door: DoorService,
    private readonly panels: DoorPanelService,
  ) {}

  @Post('door-code')
  @Roles('owner', 'manager', 'door')
  code(@Req() req: OrgRequest, @Param('id') id: string) {
    return this.door.createCode(id, req.org.memberId);
  }

  @Get('doors')
  @Roles('owner', 'manager', 'door')
  doors(@Param('id') id: string) {
    return this.panels.panel(id);
  }

  @Get('sample-tickets')
  samples(@Param('id') id: string) {
    return this.panels.samples(id);
  }

  @Post('devices/:deviceId/revoke')
  @HttpCode(204)
  @Roles('owner', 'manager')
  revoke(@Param('id') id: string, @Param('deviceId') deviceId: string) {
    return this.panels.revoke(id, deviceId);
  }
}
