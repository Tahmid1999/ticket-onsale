import 'dotenv/config';
import { generateKeyPairSync } from 'node:crypto';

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
  // A throwaway signing key, so e2e needs nothing in .env for tickets.
  process.env.TICKET_SIGNING_KEY ||= Buffer.from(
    generateKeyPairSync('ed25519')
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString(),
  ).toString('base64');
}
