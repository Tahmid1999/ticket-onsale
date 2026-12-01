import { expect, test } from './flow';

test('fan pages are dark and use the self-hosted fonts', async ({ page }) => {
  const fonts: string[] = [];
  page.on('request', (r) => {
    if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) fonts.push(r.url());
  });
  await page.goto('/en');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(14, 16, 22)');
  const family = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(family).toMatch(/Geist/);
  expect(fonts).toEqual([]);
});
