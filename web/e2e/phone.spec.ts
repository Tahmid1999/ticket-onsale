import { expect, showPath, test } from './flow';

test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

const pageWidth = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth);

test('a phone zooms into a block, picks by tap and holds from the sheet', async ({ page }) => {
  await page.goto(showPath('en'));
  await expect(page.getByRole('grid', { name: 'Seats' })).toBeVisible();
  expect(await pageWidth(page)).toBeLessThanOrEqual(375);

  await page.getByRole('button', { name: 'C', exact: true }).tap();
  await expect(page.getByRole('button', { name: 'C', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const frame = page.getByTestId('hall-frame');
  expect(await frame.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  // The page never scrolls sideways; only the hall does, inside its frame.
  expect(await pageWidth(page)).toBeLessThanOrEqual(375);

  // The block's corners and middle can all be swiped into view.
  for (const name of [
    'C, row A, seat 1,',
    'C, row A, seat 20,',
    'C, row J, seat 1,',
    'C, row J, seat 20,',
    'C, row E, seat 10,',
  ]) {
    const cell = page.getByRole('gridcell', { name: new RegExp(`^${name}`) });
    await cell.scrollIntoViewIfNeeded();
    await expect(cell).toBeInViewport();
  }

  // Zoomed, neighbouring seats are a finger apart: 24 px centre to centre at least.
  const centre = async (name: string) => {
    const b = (await page.getByRole('gridcell', { name: new RegExp(`^${name}`) }).boundingBox())!;
    return b.x + b.width / 2;
  };
  expect((await centre('C, row E, seat 11,')) - (await centre('C, row E, seat 10,'))).toBeGreaterThanOrEqual(24);

  const seat = page.getByRole('gridcell', { name: 'C, row H, seat 12, €42.00, free' });
  await seat.scrollIntoViewIfNeeded();
  await seat.tap();
  await expect(page.getByRole('gridcell', { name: 'C, row H, seat 12, €42.00, picked' })).toBeVisible();

  const sheet = page.getByTestId('sheet');
  const summary = sheet.getByRole('button', { name: /^1 seat · €42\.00/ });
  await expect(summary).toBeVisible();
  // The seat's card sits in the sheet on a phone, not over the hall.
  await expect(sheet.getByTestId('seat-card')).toContainText('C · Row H · Seat 12');

  await page.getByRole('button', { name: 'Hold 1 seat · €42.00' }).tap();
  await expect(page.getByRole('gridcell', { name: 'C, row H, seat 12, €42.00, yours' })).toBeVisible();

  // The open sheet covers most of the screen; the fan lowers it to get back to the hall.
  await sheet.getByRole('button', { name: /^Held 1 seat/ }).tap();
  await page.getByRole('button', { name: 'Whole hall' }).tap();
  expect(await pageWidth(page)).toBeLessThanOrEqual(375);
});

test('a zoomed hall comes back whole when the phone turns wider than a phone', async ({ page }) => {
  await page.goto(showPath('en'));
  await page.getByRole('button', { name: 'C', exact: true }).tap();
  const frame = page.getByTestId('hall-frame');
  expect(await frame.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  // Landscape: the zoom buttons are gone at this width, so the hall must not stay zoomed.
  await page.setViewportSize({ width: 1024, height: 768 });
  // Out of zoom: the frame no longer scrolls sideways (the whole hall is clipped to fit).
  await expect(frame).not.toHaveClass(/zoomed/);
  await expect.poll(() => frame.evaluate((el) => getComputedStyle(el).overflowX)).toBe('hidden');
  await expect(page.getByRole('button', { name: '3D hall' })).toBeVisible();
});

test.describe('a narrow window with a mouse and a keyboard', () => {
  test.use({ hasTouch: false, isMobile: false });

  test('hovering or arrowing through seats does not open the sheet', async ({ page }) => {
    await page.goto(showPath('en'));
    const summary = page.getByTestId('sheet').getByRole('button').first();
    await expect(summary).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('gridcell', { name: /^C, row C, seat 5, / }).hover();
    await expect(summary).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('gridcell', { name: /^C, row C, seat 5, / }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(summary).toHaveAttribute('aria-expanded', 'false');
  });
});
