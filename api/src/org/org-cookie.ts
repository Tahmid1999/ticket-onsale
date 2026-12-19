import type { Request, Response } from 'express';
import { Role } from '@prisma/client';
import type { Clock } from '../clock';

export const ORG_COOKIE = 'to_org';
export const ORG_TTL_MS = 24 * 3_600_000;

// Member ids are cuids, so the dots only ever separate the three fields.
export function orgCookieValue(
  memberId: string,
  clock: Clock,
  viewAs?: Role | null,
) {
  return `${memberId}.${clock.now().getTime()}.${viewAs ?? ''}`;
}

// cookie-parser leaves false here when the signature does not match.
export function readOrgCookie(req: Request, clock: Clock) {
  const v = (req.signedCookies as Record<string, unknown> | undefined)?.[
    ORG_COOKIE
  ];
  if (typeof v !== 'string') return null;
  const parts = v.split('.');
  if (parts.length !== 3 || !parts[0]) return null;
  const [memberId, issued, viewAs] = parts;
  if (viewAs && !Object.hasOwn(Role, viewAs)) return null;
  const age = clock.now().getTime() - Number(issued);
  if (!(age >= 0 && age < ORG_TTL_MS)) return null;
  return { memberId, viewAs: viewAs ? (viewAs as Role) : null };
}

export function setOrgCookie(res: Response, value: string) {
  res.cookie(ORG_COOKIE, value, {
    signed: true,
    httpOnly: true,
    sameSite: 'lax',
    // Production is HTTPS only; a dev API on http://localhost could not set it.
    secure: process.env.NODE_ENV === 'production',
    maxAge: ORG_TTL_MS,
    // Unset in dev and tests so a localhost cookie sticks.
    domain: process.env.COOKIE_DOMAIN || undefined,
  });
}
