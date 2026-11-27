import 'dotenv/config';
import { generateKeyPairSync } from 'node:crypto';
import bcrypt from 'bcryptjs';

export const TEST_ADMIN_PASSWORD = 'ops-test-password';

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
  // Always overridden: a real hash in .env must not decide what the tests log in with.
  process.env.ADMIN_PASSWORD_HASH = bcrypt.hashSync(TEST_ADMIN_PASSWORD, 4);
  // A throwaway signing key, so e2e needs nothing in .env for tickets.
  process.env.TICKET_SIGNING_KEY ||= Buffer.from(
    generateKeyPairSync('ed25519')
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString(),
  ).toString('base64');
}
