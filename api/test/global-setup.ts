import { execSync } from 'node:child_process';
import { useTestEnv } from './env';

export default function setup() {
  useTestEnv();
  execSync('npx prisma migrate deploy', { stdio: 'inherit' });
}
