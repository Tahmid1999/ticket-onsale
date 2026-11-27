import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { fanIdFrom } from './fan-cookie';

export type FanRequest = Request & { fanId: string };

@Injectable()
export class FanGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<FanRequest>();
    const id = fanIdFrom(req);
    if (!id) throw new UnauthorizedException('no fan cookie');
    req.fanId = id;
    return true;
  }
}
