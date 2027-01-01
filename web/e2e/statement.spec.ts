import type { Page } from '@playwright/test';
import { expect, scan, test } from './flow';

const API = 'http://localhost:4130';
const WS = 'ws-money';
const cors = {
  'access-control-allow-origin': 'http://localhost:3150',
  'access-control-allow-credentials': 'true',
};
const row = (showId: string, title: string, ...cents: number[]) => {
  const [grossCents, vatCents, platformFeeCents, netCents, paidOutCents] = cents;
  return { showId, title, grossCents, vatCents, platformFeeCents, netCents, paidOutCents };
};
const shows = [
  row('a', 'First night', 107_00, 7_00, 5_00, 102_00, 102_00),
  row('b', 'Second night', 53_50, 3_50, 2_50, 51_00, 0),
];

async function mock(page: Page, role: string) {
  await page.route(`${API}/org/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    const reply = (json: object) => route.fulfill({ json, headers: cors });
    if (path === '/org/me') {
      return reply({ memberId: 'm', workspaceId: WS, role, effectiveRole: role, viewAs: null });
    }
    if (path === '/org/statement') return reply({ shows });
    if (path === '/org/shows') {
      const startsAt = '2027-01-08T19:00:00.000Z';
      return reply({ shows: shows.map((s) => ({ id: s.showId, title: s.title, startsAt, status: 'on_sale' })) });
    }
    return route.fulfill({ status: 404, json: {}, headers: cors });
  });
}

const cells = (...text: string[]) => new RegExp(text.map((s) => s.replace(/\./g, '\\.')).join('\\s*'));

for (const role of ['owner', 'manager']) {
  test(`${role} sees one row per show and the totals`, async ({ page }) => {
    await mock(page, role);
    await page.goto(`/en/org/${WS}`);
    await expect(page.getByRole('heading', { name: 'Statement: real sales only' })).toBeVisible();
    const rows = page.getByRole('table', { name: 'Statement: real sales only' }).getByRole('row');
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(1)).toHaveText(cells('First night', '€107.00', '€7.00', '€100.00', '€5.00', '€102.00', '€102.00'));
    await expect(rows.nth(2)).toHaveText(cells('Second night', '€53.50', '€3.50', '€50.00', '€2.50', '€51.00', '€0.00'));
    await expect(rows.nth(3)).toHaveText(cells('Total', '€160.50', '€10.50', '€150.00', '€7.50', '€153.00', '€102.00'));
    await scan(page);
  });
}

for (const role of ['box_office', 'door']) {
  test(`${role} sees no statement`, async ({ page }) => {
    await mock(page, role);
    await page.goto(`/en/org/${WS}`);
    await expect(page.getByRole('combobox', { name: 'Show' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Statement: real sales only' })).toHaveCount(0);
  });
}
