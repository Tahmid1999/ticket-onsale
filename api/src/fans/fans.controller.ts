import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { FAN_COOKIE, fanIdFrom } from './fan-cookie';
import { FanGuard, type FanRequest } from './fan.guard';
import { isBotKey } from '../race/bot-key';
import { FansService } from './fans.service';
import { MyDataService } from './my-data.service';

// A browser only clears a cookie when these match the ones it was set with.
const cookieScope = (): CookieOptions => ({
  httpOnly: true,
  sameSite: 'lax',
  // Production is HTTPS only; a dev API on http://localhost could not set it.
  secure: process.env.NODE_ENV === 'production',
  // Unset in dev and tests so a localhost cookie sticks.
  domain: process.env.COOKIE_DOMAIN || undefined,
});

@Controller('fans')
export class FansController {
  constructor(
    private readonly fans: FansService,
    private readonly myData: MyDataService,
  ) {}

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
      ...cookieScope(),
      signed: true,
      maxAge: 24 * 3_600_000,
    });
    return { id: fan.id, displayName: fan.displayName };
  }

  @Get('me/export')
  @UseGuards(FanGuard)
  @Header('Content-Disposition', 'attachment; filename="my-data.json"')
  @Header('Cache-Control', 'no-store')
  export(@Req() req: FanRequest) {
    return this.myData.export(req.fanId);
  }

  @Delete('me')
  @HttpCode(204)
  @UseGuards(FanGuard)
  async erase(
    @Req() req: FanRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.myData.erase(req.fanId);
    res.clearCookie(FAN_COOKIE, cookieScope());
  }
}
