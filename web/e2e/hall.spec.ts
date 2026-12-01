import { expect, test } from '@playwright/test';
import { FLOOR, seatPosition, sightline } from '../src/hall';

// Pure geometry: no page, no server. The same 500 seats the API's theatre500 makes.
const seats = (['L', 'C', 'R'] as const).flatMap((section) =>
  Array.from({ length: 10 }, (_, rowIndex) =>
    Array.from({ length: section === 'C' ? 20 : 15 }, (_, i) => ({
      section,
      rowIndex,
      number: i + 1,
    })),
  ).flat(),
);
const W = 15;
const H = 13;

test('500 seats, none overlapping, all on the floor', () => {
  expect(seats).toHaveLength(500);
  const boxes = seats.map(seatPosition);
  const name = (i: number) => `${seats[i].section}-${seats[i].rowIndex + 1}-${seats[i].number}`;
  const off = boxes
    .map((b, i) => (b.x < 0 || b.y < 0 || b.x + W > FLOOR.width || b.y + H > FLOOR.height ? name(i) : ''))
    .filter(Boolean);
  expect(off).toEqual([]);
  // Collected, then one assertion: 125,000 pairs are too many for one expect each.
  const overlaps: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (!(a.x + W <= b.x || b.x + W <= a.x || a.y + H <= b.y || b.y + H <= a.y)) {
        overlaps.push(`${name(i)} ${name(j)}`);
      }
    }
  }
  expect(overlaps).toEqual([]);
});

test('L mirrors R about the middle of the floor', () => {
  for (const s of seats.filter((x) => x.section === 'L')) {
    const l = seatPosition(s);
    // Seat 1 of L is at the left wall; its mirror is the last seat of R.
    const r = seatPosition({ section: 'R', rowIndex: s.rowIndex, number: 16 - s.number });
    expect(Math.abs(l.x + W / 2 - (FLOOR.width - (r.x + W / 2)))).toBeLessThanOrEqual(1);
    expect(Math.abs(l.y - r.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(l.angle + r.angle)).toBeLessThanOrEqual(0.01);
  }
});

test('sightline: centre front sees the stage head on, back corner from far to the side', () => {
  const front = sightline({ section: 'C', rowIndex: 0, number: 10 });
  expect(Math.abs(front.offset)).toBeLessThan(0.1);
  expect(front.depth).toBe(0);
  expect(front.rowsInFront).toBe(0);
  const corner = sightline({ section: 'L', rowIndex: 9, number: 1 });
  expect(corner.offset).toBeLessThan(-0.6);
  expect(corner.depth).toBe(1);
  expect(corner.rowsInFront).toBe(9);
});
