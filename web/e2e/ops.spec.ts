import type { Page } from '@playwright/test';
import { expect, scan, showPath, test, testRedis, waitForTicket } from './flow';

// The password whose hash api/test/env.ts gives every e2e server.
const ADMIN_PASSWORD = 'ops-test-password';

const FRAME_HOSTS =
  'frame-ancestors https://tahmidalavi.com https://tahmidalavi.netlify.app https://v2--tahmidalavi.netlify.app http://localhost:3530';

async function buyOneSeat(page: Page) {
  await page.goto(showPath('en'));
  await page.getByRole('button', { name: /^2 best available · Block L, / }).click();
  await expect(page.getByText(/^yours · /)).toBeVisible();
  await page.getByRole('button', { name: /^Pay .* incl\. VAT$/ }).click();
  await page.getByRole('button', { name: 'Pay with the test stub' }).click();
  await waitForTicket(page, 'Door 1 · Block L');
}

test('the ops page lists shows and a sales table with the sale, no login', async ({ page }) => {
  await buyOneSeat(page);

  await page.goto(`/en/ops?show=${process.env.SHOW_ID}`);
  await page.getByRole('tab', { name: 'Shows' }).click();
  const shows = page.getByRole('table', { name: 'Shows' });
  await expect(shows.getByRole('row').filter({ hasText: 'Evening show' })).toBeVisible();
  await expect(shows.getByRole('row').filter({ hasText: 'Evening show' })).toContainText('onsale');

  await page.getByRole('tab', { name: 'Sales' }).click();
  // The link names the show, so the picker starts on it.
  await expect(page.locator('.ant-select-selection-item')).toHaveText('Evening show');
  const orders = page.getByRole('table', { name: 'Orders' });
  // Newest first; the other specs in the run sold tickets on this show too.
  const row = orders.getByRole('row').filter({ hasText: /Guest \d{4}/ }).first();
  await expect(row).toBeVisible();
  await expect(row).toContainText('sim');
  // The capture runs on the worker a moment after the ticket, so wait for it.
  await expect(row).toContainText('captured');
  await expect(row).toContainText('8400');
  await page.screenshot({ path: 'e2e/__shots__/ops-sales.png', fullPage: true });

  await page.getByRole('tab', { name: 'Ledger' }).click();
  const ledger = page.getByRole('table', { name: 'Last transactions' });
  await expect(ledger.getByRole('row').filter({ hasText: 'sim_psp_balance' }).first()).toBeVisible();
  await expect(page.getByRole('table', { name: 'Balances' })).toContainText('stripe_balance');
  await page.screenshot({ path: 'e2e/__shots__/ops-ledger.png', fullPage: true });

  await page.getByRole('tab', { name: 'Webhooks' }).click();
  await expect(page.getByRole('table', { name: 'Last 200 events' })).toContainText('finish_sold');
  await expect(page.getByText(/^Duplicate deliveries dropped: \d+$/)).toBeVisible();
});

test('holds update live and the German page uses German words', async ({ page, browser }) => {
  await page.goto('/de/ops');
  await page.getByRole('tab', { name: 'Gehaltene Plätze' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Betriebsansicht');
  const other = await browser.newPage();
  await other.goto(showPath('en'));
  await other.getByRole('button', { name: /^2 best available · Block C, / }).click();
  await expect(other.getByText(/^yours · /)).toBeVisible();
  const holds = page.getByRole('table', { name: 'Gehaltene Plätze' });
  await expect(holds.getByRole('row').filter({ hasText: /Guest \d{4}/ }).first()).toBeVisible({ timeout: 6000 });
  await other.close();
});

test('the ops page sends the embed list, everything else none', async ({ request }) => {
  for (const path of ['/en/ops', '/de/ops', '/en/hood', '/de/hood']) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()['content-security-policy'], path).toBe(FRAME_HOSTS);
  }
  for (const path of ['/en', '/en/privacy', `/en/shows/${process.env.SHOW_ID}`]) {
    const res = await request.get(path);
    expect(res.headers()['content-security-policy'], path).toBe("frame-ancestors 'none'");
  }
});

test('antd loads on the ops page only', async ({ page }) => {
  const antdStyles = () => page.locator('style[data-rc-order], style[data-css-hash]').count();
  await page.goto('/en');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await antdStyles()).toBe(0);
  await page.goto('/en/ops');
  await expect(page.getByRole('table', { name: 'Shows' })).toBeVisible();
  expect(await antdStyles()).toBeGreaterThan(0);
});

test('admin login shows the reset action and the reset clears the race keys', async ({ page }) => {
  await page.goto('/en/ops');
  await expect(page.getByRole('button', { name: 'Reset race' })).toHaveCount(0);

  await page.getByLabel('Admin password').fill('not it');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Wrong password.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reset race' })).toHaveCount(0);

  const redis = testRedis();
  await redis.set('race:current', '{}');
  try {
    await page.getByLabel('Admin password').fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: 'Log in' }).click();
    await page.getByRole('button', { name: 'Reset race' }).click();
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(page.getByText(/^Race state cleared/)).toBeVisible();
    expect(await redis.exists('race:current')).toBe(0);
    // The cookie lasts: a reload is still signed in.
    await page.reload();
    await expect(page.getByRole('button', { name: 'Reset race' })).toBeVisible();
  } finally {
    await redis.quit();
  }
});

test('the hood page shows a hold within moments of it being taken', async ({ page, browser }) => {
  await page.goto('/en/hood');
  await expect(page.getByText('Connected')).toBeVisible();
  const other = await browser.newPage();
  await other.goto(showPath('en'));
  await other.getByRole('button', { name: /^2 best available · Block R, / }).click();
  await expect(other.getByText(/^yours · /)).toBeVisible();
  const table = page.getByRole('table', { name: 'System events' });
  const row = table.getByRole('row').filter({ hasText: 'hold.taken' });
  await expect(row.first()).toContainText(/Guest \d{4}/);
  await expect(row.first()).toContainText('seats=2');
  await page.screenshot({ path: 'e2e/__shots__/hood.png', fullPage: true });

  // Pausing freezes the list; resuming brings the waiting events in.
  await page.getByRole('button', { name: 'Pause' }).click();
  const before = await table.getByRole('row').count();
  await other.getByRole('button', { name: 'Let these seats go' }).click();
  await expect(page.getByText(/^Paused\. \d+ newer events? (is|are) waiting\.$/)).toBeVisible();
  expect(await table.getByRole('row').count()).toBe(before);
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(table.getByRole('row').filter({ hasText: 'hold.released' })).toBeVisible();
  await other.close();
});

test('axe finds nothing serious on the ops tabs and the hood page', async ({ page }) => {
  await page.goto('/en/ops');
  await expect(page.getByRole('table', { name: 'Shows' })).toBeVisible();
  await scan(page);
  for (const tab of ['Sales', 'Holds', 'Webhooks', 'Ledger', 'Races']) {
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.getByRole('tabpanel', { name: tab })).toBeVisible();
    await scan(page);
  }
  await page.goto('/en/hood');
  await expect(page.getByText('Connected')).toBeVisible();
  await scan(page);
});
