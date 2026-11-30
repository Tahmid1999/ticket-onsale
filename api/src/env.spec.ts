import { productionEnvProblems } from './env';

const hex = (c: string) => c.repeat(64);

const good = (): NodeJS.ProcessEnv => ({
  NODE_ENV: 'production',
  TRUST_PROXY: '1',
  DATABASE_URL: `postgresql://to_app:${hex('a')}@postgres:5432/tickets?connection_limit=15`,
  REDIS_URL: 'redis://redis:6379',
  WEB_ORIGIN: 'https://tickets.example.com',
  COOKIE_DOMAIN: 'tickets-api.example.com',
  PUBLIC_API_URL: 'https://tickets-api.example.com',
  COOKIE_SECRET: hex('b'),
  ADMISSION_SECRET: hex('c'),
  STUB_WEBHOOK_SECRET: hex('d'),
  BOT_KEY: hex('e'),
  TICKET_SIGNING_KEY: Buffer.from(
    '-----BEGIN PRIVATE KEY-----'.repeat(3),
  ).toString('base64'),
  ADMIN_PASSWORD_HASH: '$2b$12$' + 'x'.repeat(53),
  STRIPE_SECRET_KEY: 'sk_test_' + 'x'.repeat(24),
  STRIPE_WEBHOOK_SECRET: 'whsec_' + 'x'.repeat(24),
});

describe('productionEnvProblems', () => {
  it('accepts a complete production env', () => {
    expect(productionEnvProblems(good())).toEqual([]);
  });

  it('names every missing variable', () => {
    const env = good();
    delete env.COOKIE_SECRET;
    delete env.WEB_ORIGIN;
    const problems = productionEnvProblems(env);
    expect(problems).toContain('COOKIE_SECRET is missing');
    expect(problems).toContain('WEB_ORIGIN is missing');
  });

  it('rejects short secrets and never prints their values', () => {
    const env = good();
    env.ADMISSION_SECRET = 'short-but-secret-value';
    const problems = productionEnvProblems(env);
    expect(problems).toEqual([
      'ADMISSION_SECRET is shorter than 32 characters',
    ]);
    expect(problems.join()).not.toContain('short-but-secret-value');
  });

  it('refuses the dev defaults even when long enough', () => {
    const env = good();
    env.COOKIE_SECRET = 'cookie_dev_only'.padEnd(40, 'x');
    env.DATABASE_URL =
      'postgresql://to_app:app_dev_only@postgres:5432/tickets?connection_limit=15';
    const problems = productionEnvProblems(env);
    expect(problems).toContain('COOKIE_SECRET is a development default');
    expect(problems).toContain('DATABASE_URL is a development default');
  });

  it('requires the proxy setting, or every fan shares one IP', () => {
    const env = good();
    delete env.TRUST_PROXY;
    expect(productionEnvProblems(env)).toEqual([
      'TRUST_PROXY must be 1 behind Caddy',
    ]);
  });

  it('refuses the stub checkout for humans and a scaled race', () => {
    const env = good();
    env.PAY_PROVIDER_FOR_HUMANS = 'stub';
    env.RACE_TIME_SCALE = '0.5';
    expect(productionEnvProblems(env)).toEqual([
      'PAY_PROVIDER_FOR_HUMANS must not be stub',
      'RACE_TIME_SCALE must be unset or 1',
    ]);
  });

  it('checks the shape of the Stripe keys and the admin hash', () => {
    const env = good();
    env.STRIPE_SECRET_KEY = 'pk_test_' + 'x'.repeat(24);
    env.STRIPE_WEBHOOK_SECRET = 'nope'.repeat(10);
    env.ADMIN_PASSWORD_HASH = 'plain-password-not-a-hash-at-all-0000';
    expect(productionEnvProblems(env)).toEqual([
      'ADMIN_PASSWORD_HASH is not a bcrypt hash',
      'STRIPE_SECRET_KEY must start with sk_test_',
      'STRIPE_WEBHOOK_SECRET must start with whsec_',
    ]);
  });

  it('refuses a live Stripe key: the demo is test mode for good', () => {
    const env = good();
    env.STRIPE_SECRET_KEY = 'sk_live_' + 'x'.repeat(24);
    expect(productionEnvProblems(env)).toEqual([
      'STRIPE_SECRET_KEY must start with sk_test_',
    ]);
  });

  it('wants the Prisma pool size set, so four processes fit under max_connections', () => {
    const env = good();
    env.DATABASE_URL = `postgresql://to_app:${hex('a')}@postgres:5432/tickets`;
    expect(productionEnvProblems(env)).toEqual([
      'DATABASE_URL must set connection_limit',
    ]);
  });

  it('refuses a pool bigger than the connection budget allows', () => {
    const env = good();
    env.DATABASE_URL = `postgresql://to_app:${hex('a')}@postgres:5432/tickets?connection_limit=16`;
    expect(productionEnvProblems(env)).toEqual([
      'DATABASE_URL connection_limit must be at most 15',
    ]);
  });
});
