import type { Page } from '@playwright/test';
import { expect, scan, test } from './flow';

const API = 'http://localhost:4130';
const WS = 'ws-door';
const cors = {
  'access-control-allow-origin': 'http://localhost:3150',
  'access-control-allow-credentials': 'true',
};
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const panel = () => ({
  doors: [
    { door: 1, sold: 120, in: 0, devices: [] },
    {
      door: 2,
      sold: 300,
      in: 184,
      devices: [
        { id: 'a', label: 'Phone A', lastSeenAt: ago(2000), pending: 0 },
        { id: 'b', label: 'Phone B', lastSeenAt: ago(4 * 60_000 + 5000), pending: 212 },
      ],
    },
  ],
  flags: [
    {
      id: 'f1',
      kind: 'duplicate',
      seat: 'C-4-07',
      door: 2,
      deviceLabel: 'Phone B',
      at: '2026-12-24T18:43:10Z',
      otherDoor: 2,
      otherDeviceLabel: 'Phone A',
      otherAt: '2026-12-24T18:42:07Z',
    },
    { id: 'f2', kind: 'override', seat: 'C-4-08', door: 1, deviceLabel: 'Phone C', at: '2026-12-24T18:44:00Z' },
    { id: 'f3', kind: 'revoked', seat: 'C-4-09', door: 2, deviceLabel: 'Phone A', at: '2026-12-24T18:45:00Z' },
  ],
});

const samples = {
  door: 2,
  tickets: ['good', 'other_door', 'refunded', 'forged'].map((kind, i) => ({
    kind,
    seat: `C-4-0${i + 1}`,
    door: kind === 'other_door' ? 3 : 2,
    text: `sample.${kind}`,
  })),
};

async function mock(page: Page, role: string, data: object = panel()) {
  const revoked: string[] = [];
  await page.route(`${API}/org/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const reply = (json: object) => route.fulfill({ json, headers: cors });
    if (path === '/org/me') {
      return reply({ memberId: 'm', workspaceId: WS, role, effectiveRole: role, viewAs: null });
    }
    if (path === '/org/shows') {
      return reply({ shows: [{ id: 's', title: 'Mock show', startsAt: '2026-12-31T19:00:00Z', status: 'onsale' }] });
    }
    if (path === '/org/shows/s/doors') return reply(data);
    if (path === '/org/shows/s/door-code') {
      return reply({ code: 'K7MPQ2XA', expiresAt: '2026-12-25T18:00:00Z' });
    }
    if (path === '/org/shows/s/sample-tickets') return reply(samples);
    if (path.endsWith('/revoke')) {
      revoked.push(path);
      return route.fulfill({ status: 204, headers: cors });
    }
    return route.fulfill({ status: 404, json: {}, headers: cors });
  });
  return revoked;
}

test('door role: counts, devices, flags, code and sample tickets', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mock(page, 'door');
  await page.goto(`/en/org/${WS}`);
  await expect(page.getByRole('heading', { name: 'Doors' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Orders' })).toHaveCount(0);
  await expect(page.getByText('184 of 300 in')).toBeVisible();
  await expect(page.getByText('No scanner yet')).toBeVisible();
  await expect(page.getByText('online', { exact: true })).toBeVisible();
  await expect(page.getByText('offline 4 min · 212 pending when last seen')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Revoke/ })).toHaveCount(0);
  await expect(
    page.getByText('C-4-07 · let in twice: Door 2 "Phone A" 19:42:07 and Door 2 "Phone B" 19:43:10'),
  ).toBeVisible();
  await expect(page.getByText(/^C-4-08 · let in at another door/)).toBeVisible();
  await expect(page.getByText(/^C-4-09 · let in after a refund/)).toBeVisible();

  await page.getByRole('button', { name: 'Get a door code' }).press('Enter');
  await expect(page.getByText('K7MPQ2XA')).toBeVisible();
  await expect(page.getByText(/^Enter this code in the scanner app/)).toBeVisible();

  await expect(page.getByRole('img', { name: 'QR code: Good ticket' })).toBeHidden();
  await page.getByText('Try the scanner').click();
  await expect(page.getByRole('img', { name: /^QR code: / })).toHaveCount(4);
  await page.getByRole('button', { name: 'Copy ticket text: Forged ticket' }).click();
  await expect(page.getByText('Copied.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('sample.forged');
  await scan(page);
});

test('manager revokes a device after confirming', async ({ page }) => {
  const revoked = await mock(page, 'manager');
  await page.goto(`/en/org/${WS}`);
  await page.getByRole('button', { name: 'Revoke Phone B' }).click();
  expect(revoked).toEqual([]);
  await page.locator('.ant-popover').getByRole('button', { name: 'Revoke' }).click();
  await expect.poll(() => revoked).toEqual(['/org/shows/s/devices/b/revoke']);
});

test('nothing flagged, in German', async ({ page }) => {
  await mock(page, 'door', { doors: [], flags: [] });
  await page.goto(`/de/org/${WS}`);
  await expect(page.getByRole('heading', { name: 'Türen' })).toBeVisible();
  await expect(page.getByText('Nichts auffällig')).toBeVisible();
});

test('box office sees no door panel', async ({ page }) => {
  await mock(page, 'box_office');
  await page.goto(`/en/org/${WS}`);
  await expect(page.getByRole('heading', { name: 'Orders' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Doors' })).toHaveCount(0);
});
