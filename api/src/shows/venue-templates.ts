export interface SeatSpec {
  section: string;
  row: string;
  number: number;
  label: string;
  door: number;
  priceCents: number;
}

const ROWS = 'ABCDEFGHIJ';

const SECTIONS = [
  { section: 'L', seatsPerRow: 15, door: 1 },
  { section: 'C', seatsPerRow: 20, door: 2 },
  { section: 'R', seatsPerRow: 15, door: 3 },
];

export const PRICE_TIERS = [
  { label: 'C A-E', cents: 5800 },
  { label: 'C F-J, L/R A-E', cents: 4200 },
  { label: 'L/R F-J', cents: 2900 },
];

function priceCents(section: string, rowIndex: number) {
  const front = rowIndex < 5;
  if (section === 'C') return front ? 5800 : 4200;
  return front ? 4200 : 2900;
}

export function theatre500(): SeatSpec[] {
  const seats: SeatSpec[] = [];
  for (const { section, seatsPerRow, door } of SECTIONS) {
    for (let r = 0; r < ROWS.length; r++) {
      for (let n = 1; n <= seatsPerRow; n++) {
        // The label counts rows from 1 (C-4-07 is row D); the row column keeps the letter.
        const label = `${section}-${r + 1}-${String(n).padStart(2, '0')}`;
        seats.push({
          section,
          row: ROWS[r],
          number: n,
          label,
          door,
          priceCents: priceCents(section, r),
        });
      }
    }
  }
  return seats;
}

const label = (section: string, r: number, n: number) =>
  `${section}-${r + 1}-${String(n).padStart(2, '0')}`;

export function club200(): SeatSpec[] {
  const seats: SeatSpec[] = [];
  for (let r = 0; r < ROWS.length; r++) {
    for (let n = 1; n <= 20; n++) {
      seats.push({
        section: 'S',
        row: ROWS[r],
        number: n,
        label: label('S', r, n),
        door: 1,
        priceCents: 3500,
      });
    }
  }
  return seats;
}

const ARENA_ROWS = 'ABCDEFGHIJKLMNOPQRST';

export function arena1200(): SeatSpec[] {
  const seats: SeatSpec[] = [];
  for (const [i, section] of ['A', 'B', 'C', 'D'].entries()) {
    for (let r = 0; r < ARENA_ROWS.length; r++) {
      const price = r < 6 ? 7900 : r < 14 ? 5900 : 3900;
      for (let n = 1; n <= 15; n++) {
        seats.push({
          section,
          row: ARENA_ROWS[r],
          number: n,
          label: label(section, r, n),
          door: i + 1,
          priceCents: price,
        });
      }
    }
  }
  return seats;
}

export const TEMPLATES = {
  club: club200,
  theatre: theatre500,
  arena: arena1200,
};

export type TemplateKey = keyof typeof TEMPLATES;
