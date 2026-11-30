import { execSync } from 'node:child_process';
import { resolve } from 'node:path';

// Runs once both servers are up: a fresh database and two shows per run. The ids and the
// test Redis URL reach the tests through the environment.
export default function setup() {
  const out = execSync('npx ts-node --transpile-only test/web-e2e-show.ts', {
    cwd: resolve(__dirname, '../../api'),
    encoding: 'utf8',
  });
  const run = JSON.parse(out.trim().split('\n').pop()!) as {
    onsale: string;
    upcoming: string;
    race: string;
    ended: string;
    redis: string;
  };
  process.env.SHOW_ID = run.onsale;
  process.env.UPCOMING_SHOW_ID = run.upcoming;
  process.env.RACE_SHOW_ID = run.race;
  process.env.ENDED_SHOW_ID = run.ended;
  process.env.E2E_REDIS_URL = run.redis;
}
