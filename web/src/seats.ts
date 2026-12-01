import type { SeatRow, SeatStatus } from './api';

export const SECTIONS = [
  { id: 'L', seats: 15, door: 1 },
  { id: 'C', seats: 20, door: 2 },
  { id: 'R', seats: 15, door: 3 },
] as const;

export const ROWS = 'ABCDEFGHIJ';

const VAT_BPS = 700;

export type SeatView = {
  id: string;
  label: string;
  section: string;
  row: string;
  rowIndex: number;
  number: number;
  priceCents: number;
  door: number;
  status: SeatStatus;
};

// What a fan sees, which is more than the API's status: the API cannot know which held
// seats are this tab's picks or this fan's hold.
export type SeatLook = 'free' | 'picked' | 'held' | 'yours' | 'paying' | 'sold';

// The API label counts rows from 1 (C-4-07 is row D, seat 7). Fans read the letter, the
// same one the map prints at the row's edge.
export function parseLabel(label: string) {
  const [section, row, number] = label.split('-');
  const rowIndex = Number(row) - 1;
  return { section, row: ROWS[rowIndex], rowIndex, number: Number(number) };
}

export function seatViews(rows: SeatRow[], status: Map<string, SeatStatus>): SeatView[] {
  return rows.map(([id, label, initial, priceCents, door]) => ({
    id,
    label,
    priceCents,
    door,
    status: status.get(id) ?? initial,
    ...parseLabel(label),
  }));
}

// Rows front to back, each one left to right across the three sections, which is also the
// order arrow keys walk.
export function gridRows(seats: SeatView[]): SeatView[][] {
  const order = new Map<string, number>(SECTIONS.map((s, i) => [s.id, i]));
  const rows: SeatView[][] = ROWS.split('').map(() => []);
  for (const s of seats) rows[s.rowIndex]?.push(s);
  for (const r of rows) {
    r.sort((a, b) => order.get(a.section)! - order.get(b.section)! || a.number - b.number);
  }
  return rows;
}

// Front-most row first, then the run closest to the middle of the section.
export function bestAvailable(seats: SeatView[], section: string, count: number) {
  const size = SECTIONS.find((s) => s.id === section)!.seats;
  const middle = (size + 1) / 2;
  for (const row of ROWS) {
    const free = new Map(
      seats
        .filter((s) => s.section === section && s.row === row && s.status === 'free')
        .map((s) => [s.number, s]),
    );
    let best: SeatView[] | null = null;
    let bestOff = Infinity;
    for (let start = 1; start + count - 1 <= size; start++) {
      const run = Array.from({ length: count }, (_, i) => free.get(start + i));
      if (run.some((s) => !s)) continue;
      const off = Math.abs(start + (count - 1) / 2 - middle);
      if (off < bestOff) {
        best = run as SeatView[];
        bestOff = off;
      }
    }
    if (best) return best;
  }
  return null;
}

// Per seat, then summed, because the API stores and rounds VAT per order line.
export const vatCents = (seats: { priceCents: number }[]) =>
  seats.reduce((n, s) => n + Math.round((s.priceCents * VAT_BPS) / (10_000 + VAT_BPS)), 0);

export const totalCents = (seats: { priceCents: number }[]) =>
  seats.reduce((n, s) => n + s.priceCents, 0);
