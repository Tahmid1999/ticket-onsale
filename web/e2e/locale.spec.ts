import { expect, test } from './flow';

const VISITORS = [
  ['en-US', '/en/org'],
  ['de-DE', '/de/org'],
  ['fr-FR', '/en/org'],
] as const;

for (const [language, path] of VISITORS) {
  test(`/org opens ${path} for a ${language} browser`, async ({ request }) => {
    const page = await request.get('/org', { headers: { 'accept-language': language } });
    expect(page.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe(path);
  });
}

test('the icon and the link preview picture load without a redirect', async ({ page, request }) => {
  await page.goto('/en');
  const preview = new URL((await page.locator('meta[property="og:image"]').getAttribute('content'))!);
  for (const url of ['/icon.svg', preview.pathname + preview.search]) {
    const file = await request.get(url, { maxRedirects: 0 });
    expect(file.headers()['content-type']).toMatch(/^image\//);
  }
});
