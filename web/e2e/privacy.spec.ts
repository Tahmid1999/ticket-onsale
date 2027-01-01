import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, scan, test } from './flow';

const API = 'http://localhost:4130';
const cors = {
  'access-control-allow-origin': 'http://localhost:3150',
  'access-control-allow-credentials': 'true',
};
const stored = { fan: { id: 'f1', displayName: 'Guest 4821' }, orders: [] };

type Reply = { status: number; json?: object } | 'offline';

async function mock(page: Page, path: string, reply: Reply) {
  const calls: string[] = [];
  await page.route(`${API}${path}`, (route) => {
    calls.push(route.request().method());
    if (reply === 'offline') return route.abort();
    return route.fulfill({ ...reply, headers: cors });
  });
  return calls;
}

const saveTickets = (page: Page) =>
  page.evaluate(() => {
    localStorage.setItem('tickets:s1', '{"show":null,"tickets":[]}');
    localStorage.setItem('hall:view', 'flat');
    sessionStorage.setItem('pass:s1', 'x');
  });

const kept = (page: Page) =>
  page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].sort());

async function confirmDelete(page: Page) {
  await page.getByRole('button', { name: 'Delete my data' }).click();
  await page.getByRole('button', { name: 'Yes, delete it' }).click();
}

test('download saves the JSON', async ({ page }) => {
  await mock(page, '/fans/me/export', { status: 200, json: stored });
  await page.goto('/en/privacy');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download my data' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('my-ticket-data.json');
  expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toEqual(stored);
  await expect(page.getByRole('status')).toHaveText('Saved as my-ticket-data.json.');
  // Safari opens the file only after the click is over, so its address has to work until then.
  expect(await page.evaluate(async (url) => (await fetch(url)).ok, file.url())).toBe(true);
});

test('download with no guest says nothing is stored', async ({ page }) => {
  await mock(page, '/fans/me/export', { status: 401, json: {} });
  await page.goto('/en/privacy');
  await page.getByRole('button', { name: 'Download my data' }).click();
  await expect(page.getByRole('status')).toHaveText('The ticket server has nothing stored for this browser.');
});

test('delete asks first, then clears the saved tickets', async ({ page }) => {
  const calls = await mock(page, '/fans/me', { status: 204 });
  await page.goto('/en/privacy');
  await saveTickets(page);
  const button = page.getByRole('button', { name: 'Delete my data' });
  await button.click();
  await expect(page.getByText(/Unused tickets stop working/)).toBeVisible();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(button).toBeFocused();
  expect(calls).toEqual([]);

  await confirmDelete(page);
  await expect(page.getByRole('status')).toHaveText('Your data is deleted.');
  await expect(button).toBeFocused();
  expect(calls).toEqual(['DELETE']);
  expect(await kept(page)).toEqual(['hall:view']);
});

const failures: [string, Reply, 'alert' | 'status', string][] = [
  ['a running payment', { status: 409, json: { error: 'paying' } }, 'alert', 'A payment is running. Try again in a minute.'],
  ['no guest', { status: 401, json: {} }, 'status', 'The ticket server has nothing stored for this browser.'],
  ['no network', 'offline', 'alert', 'The ticket server did not answer. Try again.'],
];

for (const [name, reply, role, text] of failures) {
  test(`delete with ${name} keeps the saved tickets`, async ({ page }) => {
    await mock(page, '/fans/me', reply);
    await page.goto('/en/privacy');
    await saveTickets(page);
    await confirmDelete(page);
    // Next's route announcer is an alert too.
    await expect(page.getByRole(role).filter({ hasText: text })).toBeVisible();
    expect(await kept(page)).toEqual(['hall:view', 'pass:s1', 'tickets:s1']);
  });
}

for (const [locale, name] of [
  ['en', 'Delete my data'],
  ['de', 'Meine Daten löschen'],
] as const) {
  test(`confirm is accessible (${locale})`, async ({ page }) => {
    await page.goto(`/${locale}/privacy`);
    await page.getByRole('button', { name }).click();
    await expect(page.getByTestId('sheet')).toBeVisible();
    await scan(page);
  });
}
