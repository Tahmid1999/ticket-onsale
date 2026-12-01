import { expect, scan, showPath, test, waitForTicket } from './flow';

test('queue', async ({ page }) => {
  await page.goto(showPath('en', process.env.UPCOMING_SHOW_ID));
  await expect(page.getByText(/^You're in line · /)).toBeVisible();
  await scan(page);
});

test('map, pay and ticket', async ({ page }) => {
  await page.goto(showPath('en'));
  await expect(page.getByRole('grid', { name: 'Seats' })).toBeVisible();
  await scan(page);

  await page.getByRole('button', { name: /^2 best available · Block L, / }).click();
  await expect(page.getByText(/^yours · /)).toBeVisible();
  await scan(page);

  await page.getByRole('button', { name: /^Pay .* incl\. VAT$/ }).click();
  await expect(page.getByRole('button', { name: 'Pay with the test stub' })).toBeVisible();
  await scan(page);

  await page.getByRole('button', { name: 'Pay with the test stub' }).click();
  await waitForTicket(page, 'Door 1 · Block L');
  await scan(page);
});

for (const locale of ['en', 'de'] as const) {
  test(`privacy (${locale})`, async ({ page }) => {
    await page.goto(`/${locale}/privacy`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await scan(page);
  });
}
