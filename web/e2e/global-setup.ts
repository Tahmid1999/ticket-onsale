import { execSync } from 'node:child_process';
import { resolve } from 'node:path';

// Runs once both servers are up: a fresh database and two shows per run. The ids reach
// the tests through the environment.
export default function setup() {
  const out = execSync('npx ts-node --transpile-only test/web-e2e-show.ts', {
    cwd: resolve(__dirname, '../../api'),
    encoding: 'utf8',
  });
  const ids = JSON.parse(out.trim().split('\n').pop()!) as { onsale: string; upcoming: string };
  process.env.SHOW_ID = ids.onsale;
  process.env.UPCOMING_SHOW_ID = ids.upcoming;
}
