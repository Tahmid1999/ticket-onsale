import { defineConfig, devices } from '@playwright/test';

const reuse = !process.env.CI;

export default defineConfig({
  testDir: './e2e',
  // One show is shared by every test, and each test is a new guest from the same IP.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:3150',
    timezoneId: 'Europe/Berlin',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'npx ts-node --transpile-only test/web-e2e-server.ts',
      cwd: '../api',
      url: 'http://localhost:4130/health',
      // The same race the API's own e2e runs: 200 bots a store, timings halved, so a race
      // settles in under a minute. Prod leaves all three unset (2,000 bots, scale 1).
      env: { RACE_BOTS: '200', RACE_TIME_SCALE: '0.5', ORG_BOTS: '200' },
      reuseExistingServer: reuse,
      timeout: 120_000,
    },
    {
      command: 'npm run build && npm run start',
      url: 'http://localhost:3150/en',
      reuseExistingServer: reuse,
      timeout: 300_000,
    },
  ],
});
