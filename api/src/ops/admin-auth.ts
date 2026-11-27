import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

export const ADMIN_COOKIE = 'to_admin';
export const ADMIN_TTL_MS = 2 * 3_600_000;

// cookie-parser leaves false here when the signature does not match.
export function isAdmin(req: Request) {
  const v = (req.signedCookies as Record<string, unknown> | undefined)?.[
    ADMIN_COOKIE
  ];
  return v === 'yes';
}

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    if (!isAdmin(ctx.switchToHttp().getRequest<Request>())) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
