import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';
import Redis from 'ioredis';

// ioredis with no URL falls back to localhost:6379, which could be anyone's Redis, and a
// wrong host or db here would delete someone else's keys. Only the test one passes.
export function testRedis() {
  const url = process.env.E2E_REDIS_URL;
  const u = url ? new URL(url) : null;
  if (u?.hostname !== '127.0.0.1' || u.port !== '6390' || u.pathname !== '/1') {
    throw new Error(`not the test Redis: ${url}`);
  }
  return new Redis(url!);
}

// Every test is a new guest from one IP, and the API lets one IP make 10 guests an hour.
// The counters go before each test; nothing else in Redis is touched.
export const test = base.extend<{ freshGuestLimit: void }>({
  freshGuestLimit: [
    async ({}, use) => {
      const redis = testRedis();
      const counters = await redis.keys('lim:*');
      if (counters.length) await redis.del(...counters);
      await redis.quit();
      await use();
    },
    { auto: true },
  ],
});

export { expect };

export async function scan(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  const bad = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(bad).toEqual([]);
}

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
