import type { Locator, Page, Request } from '@playwright/test';
import { expect, scan, test, testRedis } from './flow';

const API = 'http://localhost:4130';

type Store = {
  sold: number;
  seats: number;
  oversold: number;
  chargedForLostSeat: number;
  doubled: [string, number][];
  showId: string;
};
type View = { state: 'idle' } | { state: 'running' | 'done'; stores: { naive: Store; real: Store } };

// The tests run in order against one API: idle, then one race, then a refused second start.
test.describe.configure({ mode: 'serial' });

// A reused API may still carry the last run's race, whose shows global-setup has deleted.
test.beforeAll(async () => {
  const redis = testRedis();
  const keys = await redis.keys('race:*');
  if (keys.length) await redis.del(...keys);
  await redis.quit();
});

// One table per store, naive first, so a counter reads as [naive, this store].
const counter = (page: Page, name: string) =>
  page
    .getByRole('table', { name: /^(naive store|this store)$/ })
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name, exact: true }) })
    .getByRole('cell');

async function counters(page: Page, name: string) {
  const cells = await counter(page, name).allInnerTexts();
  return cells.map((c) => Number(c.replace(/[^\d]/g, '')));
}

test('idle: both stores and their counters, no race yet', async ({ page }) => {
  await page.goto('/en');
  await expect(page.getByRole('heading', { level: 1, name: 'The race' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'naive store' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'this store' })).toBeVisible();
  for (const name of ['seats sold', 'tickets issued', 'oversold', 'charged for a lost seat']) {
    await expect(counter(page, name)).toHaveCount(2);
  }
  await expect(page.getByText(/times compressed for the race/i)).toBeVisible();
  await expect(page.getByText('No race has run yet.')).toBeVisible();
  // The harness's on-sale show sits in a seeded workspace, so /shows/demo finds it and the
  // link points at it. The upcoming show has no on-sale time yet and is not offered.
  await expect(page.getByRole('link', { name: /Buy a real ticket/ })).toHaveAttribute(
    'href',
    `/en/shows/${process.env.SHOW_ID}`,
  );
  await expect(page.locator('body')).not.toContainText('NEXT_PUBLIC');
  await expect(page.getByRole('button', { name: 'Start race · 2,000 bots' })).toBeEnabled();
  // Slice 2 builds the organizer flow, so this is text, not a link to nowhere.
  await expect(page.getByRole('link', { name: /Run your own show/ })).toHaveCount(0);
  await expect(page.getByText('Run your own show')).toBeVisible();
  await expect(page.getByText('slice 2')).toBeVisible();
  await scan(page);

  await page.goto('/de');
  await expect(page.getByRole('button', { name: 'Rennen starten · 2.000 Bots' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'naiver Shop' })).toBeVisible();
  // One table per store, so each row label is there twice.
  await expect(page.getByRole('rowheader', { name: 'Plätze verkauft' })).toHaveCount(2);
  await expect(page.getByRole('rowheader', { name: 'Tickets ausgestellt' })).toHaveCount(2);
});

test('a 200-bot race: this store sells no seat twice, the naive store does', async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  // Every REST read of a seat map, so a change seen on a mounted map can be pinned on the
  // socket: in flight, or finished less than half a second ago, counts as REST activity.
  let pending = 0;
  let lastFetch = 0;
  const isSeats = (url: string) => /\/shows\/[^/]+\/seats$/.test(new URL(url).pathname);
  page.on('request', (r) => {
    if (!isSeats(r.url())) return;
    pending++;
    lastFetch = Date.now();
  });
  const landed = (r: Request) => {
    if (!isSeats(r.url())) return;
    pending--;
    lastFetch = Date.now();
  };
  page.on('requestfinished', landed);
  page.on('requestfailed', landed);
  const quiet = () => pending === 0 && Date.now() - lastFetch > 500;
  const taken = (map: Locator) =>
    map.getByRole('gridcell', { name: /, (held|paying|sold|sold \d+ times)$/ }).count();

  // The maps mount after a poll and load with a full fetch, so seats already taken by then
  // prove nothing. Passes only when a mounted map gains taken seats while no seat fetch was
  // sent or landing, between two reads of the same grid.
  async function risesOverSocket(map: Locator) {
    const deadline = Date.now() + 60_000;
    let base: { n: number; at: number } | null = null;
    while (Date.now() < deadline) {
      if (!quiet()) {
        base = null;
      } else {
        const n = await taken(map);
        if (base && n > base.n && quiet() && lastFetch < base.at) return { from: base.n, to: n };
        if (!base || !quiet() || lastFetch >= base.at) base = { n, at: Date.now() };
      }
      await page.waitForTimeout(200);
    }
    throw new Error('no seat changed over the socket within 60 s');
  }

  await page.goto('/en');
  const start = page.getByRole('button', { name: 'Start race · 2,000 bots' });
  const began = Date.now();
  await start.click();
  const status = page.getByRole('status');
  await expect(status).toHaveText(/^Race started\./);

  const naive = page.getByRole('region', { name: 'naive store' });
  const real = page.getByRole('region', { name: 'this store' });
  await expect(naive.getByRole('grid', { name: 'Seats' })).toBeVisible();
  await expect(real.getByRole('grid', { name: 'Seats' })).toBeVisible();
  await expect(page.getByText(/^running · \d+:\d\d$/)).toBeVisible();

  const naiveRise = await risesOverSocket(naive);
  const realRise = await risesOverSocket(real);
  console.log(
    `socket: naive taken ${naiveRise.from} -> ${naiveRise.to}, real ${realRise.from} -> ${realRise.to}, no seat fetch between`,
  );

  // Starting again while it runs is refused, and says the race on screen is the one.
  await start.click();
  await expect(status).toHaveText(/^A race is already running/);
  await page.screenshot({ path: 'e2e/__shots__/race-running.png', fullPage: true });
  await scan(page);

  // Done means settled: bots home and every late bank screen turned into money or not.
  let view = { state: 'idle' } as View;
  await expect
    .poll(
      async () => {
        view = await (await request.get(`${API}/race/current`)).json();
        return view.state;
      },
      { timeout: 240_000, intervals: [2_000] },
    )
    .toBe('done');
  const wall = (Date.now() - began) / 1000;
  await expect(page.getByText(/^done · started /)).toBeVisible();
  await expect(status).toHaveText(/^Race done\./);

  const [naiveSeats, realSeats] = await counters(page, 'seats sold');
  const [naiveSold, realSold] = await counters(page, 'tickets issued');
  const [naiveOver, realOver] = await counters(page, 'oversold');
  const [naiveCharged, realCharged] = await counters(page, 'charged for a lost seat');
  if (view.state !== 'done') throw new Error('unreachable');
  // The page shows what the database says, not a tally of its own.
  expect([naiveSeats, naiveSold, naiveOver, naiveCharged]).toEqual([
    view.stores.naive.seats,
    view.stores.naive.sold,
    view.stores.naive.oversold,
    view.stores.naive.chargedForLostSeat,
  ]);
  // Tickets are seats plus the seats sold again, so the naive count is not read as more seats.
  expect(naiveSold).toBe(naiveSeats + naiveOver);
  expect([realSeats, realSold, realOver, realCharged]).toEqual([
    view.stores.real.seats,
    view.stores.real.seats,
    0,
    0,
  ]);
  expect(realSeats).toBeGreaterThan(0);
  expect(naiveOver + naiveCharged).toBeGreaterThan(0);

  // Every seat the naive store sold more than once says so in its name, x2 or x3; each
  // extra ticket is one oversold.
  const doubled = view.stores.naive.doubled;
  expect(doubled.reduce((n, [, k]) => n + k - 1, 0)).toBe(naiveOver);
  const seatRows = (await (await request.get(`${API}/shows/${view.stores.naive.showId}/seats`)).json())
    .seats as [string, string][];
  const labelOf = new Map(seatRows.map(([id, label]) => [id, label]));
  const nameOf = (id: string, n: number) => {
    const [section, row, num] = labelOf.get(id)!.split('-');
    return new RegExp(`^${section}, row ${'ABCDEFGHIJ'[Number(row) - 1]}, seat ${Number(num)}, .*, sold ${n} times$`);
  };
  const checkDoubled = async (p: Page) => {
    const hall = p.getByRole('region', { name: 'naive store' });
    for (const [id, n] of doubled.slice(0, 5)) {
      await expect(hall.getByRole('gridcell', { name: nameOf(id, n) })).toHaveCount(1);
    }
    // The x2 tag is a small readable label above the seat, not squeezed into the seat's box.
    if (doubled.length) {
      const tag = await hall
        .getByRole('gridcell', { name: nameOf(doubled[0][0], doubled[0][1]) })
        .evaluate((el) => {
          const s = getComputedStyle(el, '::after');
          return { content: s.content, width: parseFloat(s.width), height: parseFloat(s.height) };
        });
      expect(tag.content).toBe(`"x${doubled[0][1]}"`);
      expect(tag.width).toBeGreaterThanOrEqual(14);
      expect(tag.height).toBeLessThanOrEqual(16);
    }
    await expect(p.getByRole('region', { name: 'this store' }).getByRole('gridcell', { name: /times$/ })).toHaveCount(0);
    const chart = p.getByRole('img', { name: 'Seats sold over the race' });
    await expect(chart).toBeVisible();
    await expect(chart.locator('path')).toHaveCount(3);
  };
  await checkDoubled(page);
  // Someone who opens the page after the race sees the same: it comes from the database.
  const late = await page.context().newPage();
  await late.goto('/en');
  await expect(late.getByText(/^done · started /)).toBeVisible();
  await checkDoubled(late);
  await late.close();

  // Above zero is a failure, so it carries the failure red; zero stays plain.
  // --fail on the dark page.
  const red = 'rgb(255, 107, 90)';
  const [naiveOverCell, realOverCell] = await counter(page, 'oversold').all();
  if (naiveOver > 0) await expect(naiveOverCell).toHaveCSS('color', red);
  await expect(realOverCell).not.toHaveCSS('color', red);
  await expect(counter(page, 'oversold').first()).toHaveText(naiveOver > 0 ? `+${naiveOver}` : '0');

  await page.screenshot({ path: 'e2e/__shots__/race-done.png', fullPage: true });
  await scan(page);

  // Side by side on a laptop, stacked on a phone, and the whole hall fits either way.
  const box = async () => [(await naive.boundingBox())!, (await real.boundingBox())!];
  let [a, b] = await box();
  expect(b.y).toBe(a.y);
  expect(b.x).toBeGreaterThan(a.x + a.width);
  await page.setViewportSize({ width: 375, height: 812 });
  // The halls resize after the viewport does, and the columns move with them.
  await expect
    .poll(async () => {
      [a, b] = await box();
      return b.y - (a.y + a.height);
    })
    .toBeGreaterThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  // The hall scales to its column a frame after the columns stack, so this waits for it.
  for (const map of [naive, real]) {
    const outside = () =>
      map.getByTestId('hall-frame').evaluate((frame) => {
        const f = frame.getBoundingClientRect();
        return [...frame.querySelectorAll('[role="gridcell"]')]
          .map((c) => c.getBoundingClientRect())
          .filter((r) => r.left < f.left || r.right > f.right || r.top < f.top || r.bottom > f.bottom)
          .length;
      });
    await expect.poll(outside, { message: 'every seat is drawn inside its frame' }).toBe(0);
  }
  await page.screenshot({ path: 'e2e/__shots__/race-phone.png', fullPage: true });
  console.log(
    `race: ${wall.toFixed(1)} s; naive sold ${naiveSold}, oversold ${naiveOver}, charged ${naiveCharged}; ` +
      `real sold ${realSold}, oversold ${realOver}, charged ${realCharged}`,
  );
});

test('a second start within a minute says so in plain words', async ({ page }) => {
  // The last race may have taken longer than a minute, so the minute is made sure of
  // with the API's own start lock rather than left to timing.
  const redis = testRedis();
  await redis.set('race:start', '1', 'PX', 60_000);
  try {
    await page.goto('/en');
    await page.getByRole('button', { name: 'Start race · 2,000 bots' }).click();
    await expect(page.getByRole('status')).toHaveText(
      'One race per minute, and the last one started less than a minute ago. Try again shortly.',
    );
  } finally {
    await redis.del('race:start');
    await redis.quit();
  }
});
