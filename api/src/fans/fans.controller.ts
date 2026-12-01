import { Controller, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { FAN_COOKIE, fanIdFrom } from './fan-cookie';
import { isBotKey } from '../race/bot-key';
import { FansService } from './fans.service';

@Controller('fans')
export class FansController {
  constructor(private readonly fans: FansService) {}

  @Post('me')
  async me(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const existingId = fanIdFrom(req);
    const existing = existingId && (await this.fans.find(existingId));
    if (existing) {
      return { id: existing.id, displayName: existing.displayName };
    }
    const fan = await this.fans.createGuest(
      req.ip ?? '',
      isBotKey(req.headers['x-bot-key']),
    );
    res.cookie(FAN_COOKIE, fan.id, {
      signed: true,
      httpOnly: true,
      sameSite: 'lax',
      // Production is HTTPS only; a dev API on http://localhost could not set it.
      secure: process.env.NODE_ENV === 'production',
      maxAge: 24 * 3_600_000,
      // Unset in dev and tests so a localhost cookie sticks.
      domain: process.env.COOKIE_DOMAIN || undefined,
    });
    return { id: fan.id, displayName: fan.displayName };
  }
}
