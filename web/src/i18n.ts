import { createNavigation } from 'next-intl/navigation';
import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  locales: ['en', 'de'],
  defaultLocale: 'en',
  // The address says which language it is, so there's nothing to remember in a cookie.
  localeCookie: false,
});

export const { Link, usePathname } = createNavigation(routing);
