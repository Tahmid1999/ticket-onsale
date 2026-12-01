import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n-request.ts');

// The same list as the API and Live Room: the portfolio hosts that embed the ops view and
// the hood page. Every other page refuses to be framed at all.
const EMBEDDERS = [
  'https://tahmidalavi.com',
  'https://tahmidalavi.netlify.app',
  'https://v2--tahmidalavi.netlify.app',
  'http://localhost:3530',
];
const csp = (value: string) => [{ key: 'Content-Security-Policy', value }];

const config: NextConfig = {
  poweredByHeader: false,
  // Where two rules set the same header on one path the later rule wins, so the
  // catch-all comes first and the embeddable pages override it.
  async headers() {
    return [
      { source: '/:path*', headers: csp("frame-ancestors 'none'") },
      {
        source: '/:locale(en|de)/:page(ops|hood)/:rest*',
        headers: csp(`frame-ancestors ${EMBEDDERS.join(' ')}`),
      },
    ];
  },
};

export default withNextIntl(config);
