import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Locator, Response } from '@playwright/test';
import { expect, showPath, test, waitForTicket } from './flow';

const isPay = (r: Response) => r.url().endsWith('/pay') && r.request().method() === 'POST';

test('buys one seat and shows the ticket with a QR, also when the API is down', async ({ page }) => {
  // In stub mode Stripe's script, and the cookies it sets, must never load.
  const stripe: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('stripe.com')) stripe.push(r.url());
  });
  await page.goto(showPath('en'));
  await page.getByRole('gridcell', { name: 'C, row F, seat 10, €42.00, free' }).click();
  await expect(page.getByRole('gridcell', { name: 'C, row F, seat 10, €42.00, picked' })).toBeVisible();
  await page.getByRole('button', { name: 'Hold 1 seat · €42.00' }).click();

  await expect(page.getByRole('gridcell', { name: 'C, row F, seat 10, €42.00, yours' })).toBeVisible();
  await expect(page.getByText(/^yours · [78]:\d\d left$/)).toBeVisible();
  await expect(page.getByText('incl. €2.75 VAT (7%)')).toBeVisible();
  await page.screenshot({ path: 'e2e/__shots__/map-hold.png', fullPage: true });

  await page.getByRole('button', { name: 'Pay €42.00 incl. VAT' }).click();
  await expect(page.getByText(/^paying · [4-7]:\d\d left$/)).toBeVisible();
  await expect(
    page.getByRole('gridcell', { name: 'C, row F, seat 10, €42.00, yours, paying' }),
  ).toBeVisible();
  await page.screenshot({ path: 'e2e/__shots__/paying.png', fullPage: true });

  await page.getByRole('button', { name: 'Pay with the test stub' }).click();
  const ticket = await waitForTicket(page, 'Door 2 · Block C · Row F · Seat 10');
  const qr = ticket.getByRole('img', { name: 'QR code for C, row F, seat 10' });
  await expect(qr).toBeVisible();
  expect(await qr.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100);
  await page.screenshot({ path: 'e2e/__shots__/ticket.png', fullPage: true });
  expect(stripe).toEqual([]);

  // At the door the connection is often what fails, so the saved copy has to stand alone.
  await page.route('http://localhost:4130/**', (r) => r.abort());
  await page.reload();
  await expect(
    page.getByText("Can't reach the ticket server. This is the copy saved on this device."),
  ).toBeVisible();
  await waitForTicket(page, 'Door 2 · Block C · Row F · Seat 10');
});

test('a hold on one page shows up held on another', async ({ browser }) => {
  const [a, b] = await Promise.all([browser.newPage(), browser.newPage()]);
  await Promise.all([a.goto(showPath('en')), b.goto(showPath('en'))]);
  await expect(b.getByRole('gridcell', { name: 'R, row G, seat 3, €29.00, free' })).toBeVisible();

  await a.getByRole('gridcell', { name: 'R, row G, seat 3, €29.00, free' }).click();
  await a.getByRole('button', { name: 'Hold 1 seat · €29.00' }).click();
  await expect(a.getByRole('gridcell', { name: 'R, row G, seat 3, €29.00, yours' })).toBeVisible();
  await expect(
    b.getByRole('gridcell', { name: 'R, row G, seat 3, €29.00, held by someone' }),
  ).toBeVisible();
});

test('sold seats carry a glyph and stay apart from free ones in forced colours', async ({ page }) => {
  await page.goto(showPath('en'));
  // Sold by the first test in this file.
  const sold = page.getByRole('gridcell', { name: 'C, row F, seat 10, €42.00, sold' });
  const free = page.getByRole('gridcell', { name: 'C, row F, seat 11, €42.00, free' });
  const glyph = (l: Locator) => l.evaluate((el) => getComputedStyle(el, '::after').content);
  const fill = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await glyph(sold)).toBe('"✕"');
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await glyph(sold)).toBe('"✕"');
  expect(await fill(sold)).not.toBe(await fill(free));
});

test('a refused admission pass goes back to the queue and says so', async ({ page }) => {
  const id = process.env.UPCOMING_SHOW_ID!;
  // Unexpired but not signed by the API. The pre-sale show never admits, so the queue stays.
  const exp = Math.floor(Date.now() / 1000) + 600;
  const pass = `x.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.x`;
  await page.addInitScript(([key, value]) => sessionStorage.setItem(key, value), [`pass:${id}`, pass]);
  await page.goto(showPath('en', id));
  await page.getByRole('gridcell', { name: 'R, row J, seat 1, €29.00, free' }).click();
  await page.getByRole('button', { name: 'Hold 1 seat · €29.00' }).click();

  await expect(page.getByRole('status')).toHaveText(
    "Your admission pass ran out, so you're back in line.",
  );
  await expect(page.locator(':focus')).toHaveAccessibleName('Queue');
  await expect(page.getByText(/^You're in line · /)).toBeVisible();
});

test('a seat someone else got first is refused in plain words', async ({ browser }) => {
  const [a, b] = await Promise.all([browser.newPage(), browser.newPage()]);
  // b never hears about a's hold, so its map still shows the seat free when it asks.
  await b.route('**/socket.io/**', (r) => r.abort());
  await Promise.all([a.goto(showPath('en')), b.goto(showPath('en'))]);
  await expect(b.getByRole('gridcell', { name: 'R, row H, seat 8, €29.00, free' })).toBeVisible();

  await a.getByRole('gridcell', { name: 'R, row H, seat 8, €29.00, free' }).click();
  await a.getByRole('button', { name: 'Hold 1 seat · €29.00' }).click();
  await expect(a.getByRole('gridcell', { name: 'R, row H, seat 8, €29.00, yours' })).toBeVisible();

  await b.getByRole('gridcell', { name: 'R, row H, seat 8, €29.00, free' }).click();
  await b.getByRole('button', { name: 'Hold 1 seat · €29.00' }).click();
  await expect(b.getByText('Someone got that seat first: R, row H, seat 8. Pick again.')).toBeVisible();
  await expect(
    b.getByRole('gridcell', { name: 'R, row H, seat 8, €29.00, held by someone' }),
  ).toBeVisible();
});

test('a reload while paying resumes the same hold and intent', async ({ page }) => {
  await page.goto(showPath('en'));
  await page.getByRole('gridcell', { name: 'R, row C, seat 5, €42.00, free' }).click();
  await page.getByRole('button', { name: 'Hold 1 seat · €42.00' }).click();

  const firstPay = page.waitForResponse(isPay);
  await page.getByRole('button', { name: 'Pay €42.00 incl. VAT' }).click();
  const first = (await (await firstPay).json()) as { clientSecret: string };
  await expect(page.getByText(/^paying · /)).toBeVisible();
  const ref = await page.getByText(/^Hold /).textContent();

  const secondPay = page.waitForResponse(isPay);
  await page.reload();
  const second = (await (await secondPay).json()) as { clientSecret: string };
  expect(second.clientSecret).toBe(first.clientSecret);
  await expect(page.getByText(/^paying · [4-7]:\d\d left$/)).toBeVisible();
  await expect(page.getByText(/^Hold /)).toHaveText(ref!);
  await expect(
    page.getByRole('gridcell', { name: 'R, row C, seat 5, €42.00, yours, paying' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Pay with the test stub' }).click();
  await waitForTicket(page, 'Door 3 · Block R · Row C · Seat 5');
});

test('/de shows the fan flow in German', async ({ page }) => {
  await page.goto(showPath('de', process.env.UPCOMING_SHOW_ID));
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.getByText(/^Du bist in der Warteschlange · /)).toBeVisible();

  await page.goto(showPath('de'));
  await expect(page.getByText('BÜHNE')).toBeVisible();
  await page.getByRole('gridcell', { name: /^C, Reihe G, Platz 2, 42,00\s€, frei$/ }).click();
  await page.getByRole('button', { name: /^1 Platz halten · 42,00\s€$/ }).click();
  await expect(page.getByText(/^deiner · noch [78]:\d\d$/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^42,00\s€ inkl\. MwSt\. bezahlen$/ })).toBeVisible();
  await expect(page.getByText('free', { exact: true })).toHaveCount(0);

  await page.getByRole('link', { name: 'English' }).click();
  await expect(page).toHaveURL(new RegExp(`/en/shows/${process.env.SHOW_ID}$`));
  await expect(page.getByText(/^yours · [78]:\d\d left$/)).toBeVisible();
});

test('no fan-facing string names an environment variable', () => {
  for (const locale of ['en', 'de']) {
    const copy = readFileSync(resolve(__dirname, `../messages/${locale}.json`), 'utf8');
    // NEXT_PUBLIC_STRIPE_PK, BOT_KEY and the like: setup hints go to code and the console.
    expect(copy.match(/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/g)).toBeNull();
  }
});
