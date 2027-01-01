import { readFile } from 'node:fs/promises';
import { expect, showPath, test, waitForTicket } from './flow';

// privacy.spec.ts fakes the API. This is the one run against the real one.
test('a guest with tickets downloads their data, deletes it and starts again as nobody', async ({ page }) => {
  await page.goto(showPath('en'));
  await page.getByRole('button', { name: /^2 best available · Block L, / }).click();
  await page.getByRole('button', { name: /^Pay .* incl\. VAT$/ }).click();
  await page.getByRole('button', { name: 'Pay with the test stub' }).click();
  await waitForTicket(page, 'Door 1 · Block L');

  await page.goto('/en/privacy');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download my data' }).click();
  const data = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(data.guest.displayName).toMatch(/^Guest /);
  expect(data.orders).toHaveLength(1);
  expect(data.orders[0].tickets).toHaveLength(2);

  await page.getByRole('button', { name: 'Delete my data' }).click();
  await page.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(page.getByRole('status')).toHaveText('Your data is deleted.');

  await page.getByRole('button', { name: 'Download my data' }).click();
  await expect(page.getByRole('status')).toHaveText('The ticket server has nothing stored for this browser.');

  await page.goto(showPath('en'));
  await expect(page.getByRole('grid', { name: 'Seats' })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
});
