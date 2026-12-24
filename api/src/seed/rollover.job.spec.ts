import { lastRollover } from './rollover.job';

describe('lastRollover', () => {
  it.each([
    ['on the minute', '2026-12-21T03:00:00Z', '2026-12-21T03:00:00.000Z'],
    ['a second before', '2026-12-21T02:59:59Z', '2026-12-14T03:00:00.000Z'],
    ['on the Sunday', '2026-12-27T23:00:00Z', '2026-12-21T03:00:00.000Z'],
    ['in summer time', '2027-07-07T12:00:00Z', '2027-07-05T03:00:00.000Z'],
  ])('%s', (_, now, due) => {
    expect(lastRollover(new Date(now)).toISOString()).toBe(due);
  });
});
