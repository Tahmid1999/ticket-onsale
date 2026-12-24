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
  // A pass: named for its seat, says which door, and the code on white so a scanner reads it.
  const pass = page.getByRole('article', { name: 'Ticket, C, row F, seat 10' });
  await expect(pass).toBeVisible();
  await expect(pass).toContainText('Show this at Door 2');
  expect(await qr.evaluate((img) => getComputedStyle(img.parentElement!).backgroundColor)).toBe(
    'rgb(255, 255, 255)',
  );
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

test('a second tab that runs into the paying hold can still pay for it', async ({ browser }) => {
  // One browser, two tabs: the same fan cookie, but each tab queues for its own pass.
  const ctx = await browser.newContext();
  const a = await ctx.newPage();
  await a.goto(showPath('en'));
  await a.getByRole('gridcell', { name: 'L, row D, seat 4, €42.00, free' }).click();
  const b = await ctx.newPage();
  await b.goto(showPath('en'));
  await expect(b.getByRole('gridcell', { name: 'L, row D, seat 6, €42.00, free' })).toBeVisible();

  await a.getByRole('button', { name: 'Hold 1 seat · €42.00' }).click();
  await a.getByRole('button', { name: 'Pay €42.00 incl. VAT' }).click();
  await expect(a.getByText(/^paying · /)).toBeVisible();

  await b.getByRole('gridcell', { name: 'L, row D, seat 6, €42.00, free' }).click();
  await b.getByRole('button', { name: 'Hold 1 seat · €42.00' }).click();
  await expect(b.getByText('You already hold seats for this show. Here they are.')).toBeVisible();
  await b.getByRole('button', { name: 'Pay with the test stub' }).click();
  await waitForTicket(b, 'Door 1 · Block L · Row D · Seat 4');
  await ctx.close();
});

test('a second tab whose resume fails tells the fan instead of throwing', async ({ browser }) => {
  const ctx = await browser.newContext();
  const a = await ctx.newPage();
  await a.goto(showPath('en'));
  await a.getByRole('gridcell', { name: 'R, row H, seat 1, €29.00, free' }).click();
  const b = await ctx.newPage();
  await b.goto(showPath('en'));
  await expect(b.getByRole('gridcell', { name: 'R, row H, seat 3, €29.00, free' })).toBeVisible();

  await a.getByRole('button', { name: 'Hold 1 seat · €29.00' }).click();
  await a.getByRole('button', { name: 'Pay €29.00 incl. VAT' }).click();
  await expect(a.getByText(/^paying · /)).toBeVisible();

  const unhandled: string[] = [];
  b.on('pageerror', (e) => unhandled.push(e.message));
  await b.route('**/holds/*/pay', (r) => r.abort());
  await b.getByRole('gridcell', { name: 'R, row H, seat 3, €29.00, free' }).click();
  await b.getByRole('button', { name: 'Hold 1 seat · €29.00' }).click();
  await expect(b.getByRole('status').filter({ hasText: /didn't answer/ })).toBeVisible();
  expect(unhandled).toEqual([]);
  await ctx.close();
});

test('a reload after the payment went through waits for the ticket, with no second payment', async ({
  page,
}) => {
  await page.goto(showPath('en'));
  await page.getByRole('gridcell', { name: 'L, row E, seat 2, €42.00, free' }).click();
  await page.getByRole('button', { name: 'Hold 1 seat · €42.00' }).click();
  await page.getByRole('button', { name: 'Pay €42.00 incl. VAT' }).click();
  const authorized = page.waitForResponse((r) => r.url().endsWith('/authorize'));
  await page.getByRole('button', { name: 'Pay with the test stub' }).click();
  await authorized;

  // The stub holds the authorization in processing for 1.2 s, so the reload lands on a
  // paying hold whose money is already on its way.
  const again = page.waitForResponse(isPay);
  await page.reload();
  const { status } = (await (await again).json()) as { status: string };
  expect(['processing', 'requires_capture']).toContain(status);
  await expect(page.getByText('Waiting for the bank. Your tickets show here as soon as it says yes.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pay with the test stub' })).toHaveCount(0);
  await waitForTicket(page, 'Door 1 · Block L · Row E · Seat 2');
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

// The privacy page is in his own voice ("one cookie of mine"); everything else is the app.
test('app copy says hold, not reserve, cart or lock, and never speaks as "I"', () => {
  const banned = {
    en: [/\breserv/i, /\bcart\b/i, /\block/i, /\bI\b/, /\bI'/],
    de: [/reservier/i, /warenkorb/i, /sperr/i, /\bich\b/i],
  };
  for (const locale of ['en', 'de'] as const) {
    const { privacy, ...app } = JSON.parse(
      readFileSync(resolve(__dirname, `../messages/${locale}.json`), 'utf8'),
    ) as Record<string, unknown>;
    expect(privacy).toBeTruthy();
    const copy = JSON.stringify(app);
    for (const word of banned[locale]) expect(copy).not.toMatch(word);
  }
});

test('no fan-facing string names an environment variable', () => {
  for (const locale of ['en', 'de']) {
    const copy = readFileSync(resolve(__dirname, `../messages/${locale}.json`), 'utf8');
    // NEXT_PUBLIC_STRIPE_PK, BOT_KEY and the like: setup hints go to code and the console.
    expect(copy.match(/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/g)).toBeNull();
  }
});

test('a race show has no buy flow, only a way back to the race', async ({ page }) => {
  await page.goto(showPath('en', process.env.RACE_SHOW_ID));
  await expect(page.getByText("This show is part of the race and isn't for sale.")).toBeVisible();
  await expect(page.getByRole('grid')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Queue' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to the race' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'The race' })).toBeVisible();

  await page.goto(showPath('de', process.env.RACE_SHOW_ID));
  await expect(
    page.getByText('Diese Show gehört zum Rennen und ist nicht im Verkauf.'),
  ).toBeVisible();
});

test('the queue of an ended show says so instead of "you lost your place"', async ({ page }) => {
  await page.goto(showPath('en', process.env.ENDED_SHOW_ID));
  await expect(page.getByText('This show has ended.')).toBeVisible();
  await expect(page.getByText(/lost your place/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Join again' })).toHaveCount(0);

  await page.goto(showPath('de', process.env.ENDED_SHOW_ID));
  await expect(page.getByText('Diese Show ist vorbei.')).toBeVisible();
});

test('the hall fits the page at phone, tablet and desktop widths', async ({ page }) => {
  for (const [width, height] of [
    [1280, 800],
    [768, 1024],
    [375, 812],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(showPath('en'));
    await expect(page.getByRole('grid', { name: 'Seats' })).toBeVisible();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide, `${width} px`).toBeLessThanOrEqual(width);
    // In both views every seat is drawn inside the hall's box: none clipped at the sides
    // or the near rows.
    for (const view of ['3D hall', 'Flat']) {
      await page.getByRole('button', { name: view }).click();
      const outside = await page.evaluate(async () => {
        // A fixed sleep measured the hall mid-tilt on a busy machine.
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const frame = document.querySelector('[data-testid="hall-frame"]')!;
        const moving = frame.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition);
        await Promise.allSettled(moving.map((a) => a.finished));
        const hall = document.querySelector('[data-testid="hall-frame"]')!.getBoundingClientRect();
        return [...document.querySelectorAll('[role="gridcell"]')]
          .map((c) => c.getBoundingClientRect())
          .filter((r) => r.left < hall.left || r.right > hall.right || r.top < hall.top || r.bottom > hall.bottom)
          .length;
      });
      expect(outside, `${width} px, ${view}`).toBe(0);
    }
  }
});

test('3D and Flat show the same picks, and the choice is kept', async ({ page }) => {
  await page.goto(showPath('en'));
  // A seat no other test in this file touches.
  const seat = page.getByRole('gridcell', { name: 'L, row C, seat 5, €42.00, free' });
  await seat.focus();
  await page.keyboard.press('Enter');
  const picked = page.getByRole('gridcell', { name: 'L, row C, seat 5, €42.00, picked' });
  await expect(picked).toBeFocused();
  await expect(page.getByRole('button', { name: '3D hall' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Flat' }).click();
  await expect(page.getByRole('button', { name: 'Flat' })).toHaveAttribute('aria-pressed', 'true');
  await expect(picked).toBeVisible();
  // Back on the map, the roving tab stop is still the seat the fan was on.
  await expect(picked).toHaveAttribute('tabindex', '0');

  await page.reload();
  await expect(page.getByRole('grid', { name: 'Seats' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Flat' })).toHaveAttribute('aria-pressed', 'true');
});

test('a seat card shows where the seat is and its view of the stage', async ({ page }) => {
  await page.goto(showPath('en'));
  await page.getByRole('gridcell', { name: 'C, row E, seat 4, €58.00, free' }).focus();
  const card = page.getByTestId('seat-card');
  await expect(card).toBeVisible();
  // Seat 4 of 20: 3 seats to the left aisle, 16 to the right; the nearer counts.
  for (const text of ['C · Row E · Seat 4', '€58.00', 'Door 2', '3 from the aisle', 'free']) {
    await expect(card).toContainText(text);
  }
  await expect(card.locator('svg')).toBeVisible();
  // Only the seat's own name speaks; the card repeats it for the eye.
  await expect(card).toHaveAttribute('aria-hidden', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(card).toContainText('C · Row E · Seat 5');
});

test('a seat another fan takes pulses, and its open card says so', async ({ browser }) => {
  const [a, b] = await Promise.all([browser.newPage(), browser.newPage()]);
  await Promise.all([a.goto(showPath('en')), b.goto(showPath('en'))]);
  const seat = (p: typeof a, state: string) =>
    p.getByRole('gridcell', { name: `R, row D, seat 9, €42.00, ${state}` });

  await seat(a, 'free').focus();
  const card = a.getByTestId('seat-card');
  await expect(card).toContainText('R · Row D · Seat 9');
  await expect(a.getByTestId('taken-recently')).toBeHidden();

  await seat(b, 'free').click();
  await b.getByRole('button', { name: 'Hold 1 seat · €42.00' }).click();

  const held = seat(a, 'held by someone');
  await expect(held).toBeVisible();
  await expect(held).toHaveAttribute('data-pulse', '');
  await expect(card).toContainText('held by someone');
  await expect(a.getByTestId('taken-recently')).toHaveText('1 seat taken in the last minute');
  // Disabled to assistive tech, so Playwright would wait for it; a fan can still click.
  await held.click({ force: true });
  await expect(held).toBeVisible();

  // The fan's own pick is not someone else taking a seat.
  const mine = a.getByRole('gridcell', { name: 'R, row D, seat 11, €42.00, free' });
  await mine.click();
  const picked = a.getByRole('gridcell', { name: 'R, row D, seat 11, €42.00, picked' });
  await expect(picked).toBeVisible();
  await expect(picked).not.toHaveAttribute('data-pulse');
});

test('a hold shows the steps and a ring that survives a reload', async ({ page }) => {
  await page.goto(showPath('en'));
  await page.getByRole('gridcell', { name: 'L, row G, seat 8, €29.00, free' }).click();
  await page.getByRole('button', { name: 'Hold 1 seat · €29.00' }).click();
  await expect(page.getByText(/^yours · [78]:\d\d left$/)).toBeVisible();

  const steps = page.getByRole('list', { name: 'Steps' });
  await expect(steps.getByRole('listitem')).toHaveText([/Seats/, /Pay/, /Ticket/]);
  await expect(steps.getByRole('listitem').nth(0)).toContainText('done');
  await expect(steps.getByRole('listitem').nth(1)).toHaveAttribute('aria-current', 'step');

  const ring = page.getByTestId('hold-ring');
  const fraction = async () => Number(await ring.getAttribute('data-fraction'));
  await expect(ring).toBeVisible();
  expect(await fraction()).toBeGreaterThan(0.9);
  expect(await fraction()).toBeLessThanOrEqual(1);

  // Back from a reload: the same hold, so a ring nearly full, not one that starts over.
  await page.reload();
  await expect(page.getByText(/^yours · [78]:\d\d left$/)).toBeVisible();
  await expect(ring).toBeVisible();
  expect(await fraction()).toBeGreaterThan(0.85);
  expect(await fraction()).toBeLessThanOrEqual(1);
});

test('the queue shows the place in big figures and a progress bar', async ({ page }) => {
  await page.goto(showPath('en', process.env.UPCOMING_SHOW_ID));
  await expect(page.getByText(/^You're in line · /)).toBeVisible();
  const place = page.getByTestId('queue-place');
  await expect(place).toBeVisible();
  expect(await place.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/Geist Mono/);
  const bar = page.getByRole('progressbar', { name: 'Place in line' });
  await expect(bar).toBeVisible();
  const now = Number(await bar.getAttribute('aria-valuenow'));
  expect(now).toBeGreaterThanOrEqual(0);
  expect(now).toBeLessThanOrEqual(100);
});

test("the fan's own hold never pulses as someone else's, even when the socket is first", async ({
  page,
}) => {
  await page.goto(showPath('en'));
  // The hold lands on the server at once; its answer reaches the page 1.5 s later, so the
  // socket's news of the seat arrives first.
  await page.route('**/shows/*/holds', async (route) => {
    const res = await route.fetch();
    await new Promise((r) => setTimeout(r, 1500));
    await route.fulfill({ response: res });
  });
  await page.getByRole('gridcell', { name: 'L, row J, seat 3, €29.00, free' }).click();
  await page.getByRole('button', { name: 'Hold 1 seat · €29.00' }).click();
  const cell = page.getByRole('gridcell', { name: /^L, row J, seat 3, / });
  await page.waitForTimeout(1200);
  await expect(cell).not.toHaveAccessibleName(/held by someone$/);
  await expect(cell).not.toHaveAttribute('data-pulse');
  await expect(page.getByTestId('taken-recently')).toBeHidden();
  await expect(page.getByRole('gridcell', { name: 'L, row J, seat 3, €29.00, yours' })).toBeVisible();
  await expect(page.getByTestId('taken-recently')).toBeHidden();
});
