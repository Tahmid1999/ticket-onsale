import createMiddleware from 'next-intl/middleware';
import { routing } from './src/i18n';

export default createMiddleware(routing);

export const config = {
  // Two backslashes: JavaScript drops a single one, and then only "/" matches.
  matcher: '/((?!_next|.*\\..*).*)',
};
