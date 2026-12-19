const PLAIN = [
  'DATABASE_URL',
  'REDIS_URL',
  'WEB_ORIGIN',
  'COOKIE_DOMAIN',
  'PUBLIC_API_URL',
  'TICKET_SIGNING_KEY',
  'ADMIN_PASSWORD_HASH',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
];
const SECRETS = [
  'COOKIE_SECRET',
  'ADMISSION_SECRET',
  'STUB_WEBHOOK_SECRET',
  'BOT_KEY',
];
const SECRET_MIN = 32;
// Every placeholder in .env.example ends in _dev_only; one of them reaching production
// would mean the signed cookies and admission passes can be forged by anyone who read the repo.
const DEV_DEFAULT = /_dev_only/;

// Returns what is wrong, never the values: the list ends up in a log.
// Prisma's pool per process; see the budget in .env.example.
const MAX_POOL = 15;

export function productionEnvProblems(env: NodeJS.ProcessEnv): string[] {
  const out: string[] = [];
  const set = (k: string) => !!env[k];

  if (env.TRUST_PROXY !== '1') out.push('TRUST_PROXY must be 1 behind Caddy');

  for (const k of [...PLAIN, ...SECRETS]) {
    if (!set(k)) out.push(`${k} is missing`);
    else if (DEV_DEFAULT.test(env[k]!)) {
      out.push(`${k} is a development default`);
    } else if (SECRETS.includes(k) && env[k]!.length < SECRET_MIN) {
      out.push(`${k} is shorter than ${SECRET_MIN} characters`);
    }
  }

  if (
    set('ADMIN_PASSWORD_HASH') &&
    !/^\$2[aby]\$\d\d\$/.test(env.ADMIN_PASSWORD_HASH!)
  ) {
    out.push('ADMIN_PASSWORD_HASH is not a bcrypt hash');
  }
  // Test mode for good, as the spec says: a live key here would let the demo take money.
  if (
    set('STRIPE_SECRET_KEY') &&
    !env.STRIPE_SECRET_KEY!.startsWith('sk_test_')
  ) {
    out.push('STRIPE_SECRET_KEY must start with sk_test_');
  }
  // Prisma sizes its pool from the CPU count it sees, so the total across the replicas,
  // the worker and a seed run would change with the box. Set, it is known: see .env.example.
  if (
    set('DATABASE_URL') &&
    !/[?&]connection_limit=\d+/.test(env.DATABASE_URL!)
  ) {
    out.push('DATABASE_URL must set connection_limit');
  }
  // 15 a process: api1, api2, worker and a seed run are 60 of Postgres's 100 connections.
  const pool = Number(
    env.DATABASE_URL?.match(/[?&]connection_limit=(\d+)/)?.[1],
  );
  if (pool > MAX_POOL) {
    out.push(`DATABASE_URL connection_limit must be at most ${MAX_POOL}`);
  }
  if (
    set('STRIPE_WEBHOOK_SECRET') &&
    !env.STRIPE_WEBHOOK_SECRET!.startsWith('whsec_')
  ) {
    out.push('STRIPE_WEBHOOK_SECRET must start with whsec_');
  }
  if (env.PAY_PROVIDER_FOR_HUMANS === 'stub') {
    out.push('PAY_PROVIDER_FOR_HUMANS must not be stub');
  }
  if (env.RACE_TIME_SCALE && env.RACE_TIME_SCALE !== '1') {
    out.push('RACE_TIME_SCALE must be unset or 1');
  }
  // Optional: unset only switches reconciliation off. A typo must not, so it stops the boot.
  if (set('RECON_SINCE') && !reconSince(env)) {
    out.push('RECON_SINCE must be an ISO time with a zone');
  }
  return out;
}

const ISO_WITH_ZONE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

// Stripe objects created before this time are never reconciled. Without a zone the time
// would be read in the box's local zone, so one is required.
export function reconSince(env: NodeJS.ProcessEnv = process.env): Date | null {
  const v = env.RECON_SINCE;
  if (!v || !ISO_WITH_ZONE.test(v)) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function assertProductionEnv(env: NodeJS.ProcessEnv = process.env) {
  if (env.NODE_ENV !== 'production') return;
  const problems = productionEnvProblems(env);
  if (problems.length) {
    throw new Error(
      `refusing to start, fix the environment:\n  ${problems.join('\n  ')}`,
    );
  }
}
