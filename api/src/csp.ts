import type { NextFunction, Request, Response } from 'express';

// Same list as Live Room: the portfolio hosts that embed the ops view and the hood page.
export const EMBEDDERS = [
  'https://tahmidalavi.com',
  'https://tahmidalavi.netlify.app',
  'https://v2--tahmidalavi.netlify.app',
  'http://localhost:3530',
];

const EMBEDDABLE = /^\/(ops|hood)(\/|$)/;

// Only the read-only ops and hood routes may sit in someone else's iframe.
export function frameAncestors(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  res.setHeader(
    'Content-Security-Policy',
    EMBEDDABLE.test(req.path)
      ? `frame-ancestors ${EMBEDDERS.join(' ')}`
      : "frame-ancestors 'none'",
  );
  next();
}
