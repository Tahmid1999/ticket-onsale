import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { CLOCK, type Clock } from '../clock';

export const ADMIN_COOKIE = 'to_admin';
export const ADMIN_TTL_MS = 2 * 3_600_000;

// The signed value is the login time, checked here, because Max-Age is only the browser's
// promise: a copied cookie would otherwise stay good forever.
export function adminCookieValue(clock: Clock) {
  return String(clock.now().getTime());
}

// cookie-parser leaves false here when the signature does not match.
export function isAdmin(req: Request, clock: Clock) {
  const v = (req.signedCookies as Record<string, unknown> | undefined)?.[
    ADMIN_COOKIE
  ];
  const age = clock.now().getTime() - Number(v);
  return typeof v === 'string' && age >= 0 && age < ADMIN_TTL_MS;
}

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  canActivate(ctx: ExecutionContext) {
    if (!isAdmin(ctx.switchToHttp().getRequest<Request>(), this.clock)) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
