import { expect, showPath, test } from './flow';

test('the privacy page names every cookie a visitor gets', async ({ context, page }) => {
  await page.goto(showPath('en'));
  await expect(page.getByRole('grid', { name: 'Seats' })).toBeVisible();
  await page.getByRole('link', { name: 'Deutsch' }).click();
  await expect(page).toHaveURL(/\/de\/shows\//);

  await page.goto('/en/org');
  await page.getByLabel('Show title').fill('Cookie night');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Cookie night', level: 2 })).toBeVisible();

  const cookies = (await context.cookies()).map((c) => c.name).sort();
  expect(cookies).toEqual(['to_fan', 'to_org']);

  for (const locale of ['en', 'de']) {
    await page.goto(`/${locale}/privacy`);
    const named = await page.getByRole('main').locator('code').allInnerTexts();
    // Caddy sets lb in front of the API. These tests talk to the API directly.
    expect(named, locale).toEqual(expect.arrayContaining([...cookies, 'lb']));
  }
});
