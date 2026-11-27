import { Request } from 'express';

export const FAN_COOKIE = 'to_fan';

// cookie-parser sets the value to false when the signature does not match.
export function fanIdFrom(req: Request): string | undefined {
  const v = (req.signedCookies as Record<string, unknown> | undefined)?.[
    FAN_COOKIE
  ];
  return typeof v === 'string' ? v : undefined;
}
