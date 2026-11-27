import { test as base, expect, type Page } from '@playwright/test';
import Redis from 'ioredis';

// Every test is a new guest from one IP, and the API lets one IP make 10 guests an hour.
// The counters go before each test; nothing else in Redis is touched.
export const test = base.extend<{ freshGuestLimit: void }>({
  freshGuestLimit: [
    async ({}, use) => {
      const url = process.env.E2E_REDIS_URL;
      // ioredis with no URL falls back to localhost:6379, which could be anyone's Redis.
      if (!url?.endsWith('/1')) throw new Error(`not the test Redis: ${url}`);
      const redis = new Redis(url);
      const counters = await redis.keys('lim:*');
      if (counters.length) await redis.del(...counters);
      await redis.quit();
      await use();
    },
    { auto: true },
  ],
});

export { expect };

export const showPath = (locale: 'en' | 'de', id = process.env.SHOW_ID) =>
  `/${locale}/shows/${id}`;

export const focused = (page: Page) => page.locator(':focus');

// Tabs forward until the focused element's name matches. The cap is far below the 500
// seats, so reaching anything past the map also proves the map is a single tab stop.
export async function tabTo(page: Page, name: string | RegExp, cap = 40) {
  for (let i = 0; i < cap; i++) {
    await page.keyboard.press('Tab');
    const now = await focused(page).evaluate(
      (el) => el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '',
    );
    if (typeof name === 'string' ? now === name : name.test(now)) return;
  }
  throw new Error(`nothing named ${name} within ${cap} tabs`);
}

export async function waitForTicket(page: Page, line: string) {
  const ticket = page.getByRole('article').filter({ hasText: line });
  await expect(ticket.first()).toBeVisible({ timeout: 30_000 });
  return ticket.first();
}
