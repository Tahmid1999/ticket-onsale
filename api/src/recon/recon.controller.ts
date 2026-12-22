import { Controller, Get, Inject, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import Redis from 'ioredis';
import { AdminGuard } from '../ops/admin-auth';
import { OrgGuard } from '../org/org.guard';
import { Roles, type OrgCtx } from '../org/roles.decorator';
import { REDIS } from '../redis';
import { ReconService } from './recon.service';

type OrgRequest = Request & { org: OrgCtx };

export const dropNextKey = (workspaceId: string) =>
  `recon:drop-next:${workspaceId}`;
const DROP_TTL_S = 600;

@Controller('org')
export class ReconController {
  constructor(
    private readonly recon: ReconService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  // The demo's "lose a webhook" button: the next Stripe event for this workspace's
  // intents is answered 200 and thrown away, as if it never arrived.
  @Post('demo/lose-next-webhook')
  @UseGuards(OrgGuard)
  @Roles('owner')
  async loseNextWebhook(@Req() req: OrgRequest) {
    await this.redis.set(
      dropNextKey(req.org.workspaceId),
      '1',
      'EX',
      DROP_TTL_S,
    );
    return { armed: true, expiresInSeconds: DROP_TTL_S };
  }

  @Post('recon/run')
  @UseGuards(AdminGuard)
  run() {
    return this.recon.run('button');
  }

  @Get('recon/latest')
  @UseGuards(OrgGuard)
  @Roles('owner', 'manager')
  latest(@Req() req: OrgRequest) {
    return this.recon.latest(req.org.workspaceId);
  }
}
