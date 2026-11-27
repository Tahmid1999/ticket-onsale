import 'dotenv/config';

// Tests never touch the dev database or Redis db 0.
export function useTestEnv() {
  process.env.DATABASE_URL = process.env.DATABASE_URL!.replace(
    /\/tickets$/,
    '/tickets_test',
  );
  process.env.OWNER_DATABASE_URL = process.env.OWNER_DATABASE_URL!.replace(
    /\/tickets$/,
    '/tickets_test',
  );
  process.env.REDIS_URL = process.env.REDIS_URL!.replace(/\/\d*$/, '') + '/1';
}
