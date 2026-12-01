import 'dotenv/config';
import { generateKeyPairSync } from 'node:crypto';
import bcrypt from 'bcryptjs';

export const TEST_ADMIN_PASSWORD = 'ops-test-password';

// Only the database name changes; a query string (connection_limit) stays. Refuses rather
// than run against a database it could not rename, since resetDb truncates every table.
function testDb(url: string) {
  const out = url.replace(/\/tickets(?=\?|$)/, '/tickets_test');
  if (!/\/tickets_test(\?|$)/.test(out)) {
    throw new Error('the e2e suites only run against a database named tickets');
  }
  return out;
}

// Tests never touch the dev database or Redis db 0.
export function useTestEnv() {
  process.env.DATABASE_URL = testDb(process.env.DATABASE_URL!);
  process.env.OWNER_DATABASE_URL = testDb(process.env.OWNER_DATABASE_URL!);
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
