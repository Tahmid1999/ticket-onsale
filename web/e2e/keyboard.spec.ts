import { expect, focused, showPath, tabTo, test, waitForTicket } from './flow';

test('buys a seat with the keyboard only', async ({ page }) => {
  await page.goto(showPath('en'));
  await expect(page.getByRole('grid', { name: 'Seats' })).toBeVisible();
  // Admitted from the queue: told so, and focus is on the map, not back at the page top.
  await expect(page.getByRole('status')).toHaveText(
    "You're through. Your admission pass is good for 10 minutes.",
  );
  await expect(focused(page)).toHaveAccessibleName('Seat map');

  await tabTo(page, /^L, row A, seat 1, /, 1);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveAccessibleName('L, row B, seat 3, €42.00, free');
  // Up past the front row stays on the front row.
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(focused(page)).toHaveAccessibleName('L, row A, seat 3, €42.00, free');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(focused(page)).toHaveAccessibleName('L, row B, seat 3, €42.00, picked');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await page.keyboard.press('Space');
  await expect(focused(page)).toHaveAccessibleName('L, row B, seat 4, €42.00, free');

  await tabTo(page, 'Hold 1 seat · €42.00');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Held L, row B, seat 3.');

  await tabTo(page, 'Pay €42.00 incl. VAT');
  await page.keyboard.press('Enter');
  // The stub button appears once /pay answers; tabbing before that runs off the page.
  await expect(page.getByRole('button', { name: 'Pay with the test stub' })).toBeVisible();
  await tabTo(page, 'Pay with the test stub');
  await page.keyboard.press('Enter');
  await waitForTicket(page, 'Door 1 · Block L · Row B · Seat 3');
});
