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

test('links carry a preview image and a description', async ({ page, request }) => {
  const img = await request.get('/en/opengraph-image');
  expect(img.status()).toBe(200);
  expect(img.headers()['content-type']).toBe('image/png');

  await page.goto('/en');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /opengraph-image/);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    /2,000 bots, 500 seats, two stores/,
  );
  await page.goto('/de');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    /2\.000 Bots, 500 Plätze, zwei Shops/,
  );
  await page.goto(`/en/shows/${process.env.SHOW_ID}`);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /opengraph-image/);
});
