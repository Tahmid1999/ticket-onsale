// Where each of the 500 seats stands in the hall. Pure numbers in floor pixels: the 3D map,
// the view-from-seat drawing and the link preview all read these, so all three agree.

type Place = { section: string; rowIndex: number; number: number };

export const FLOOR = { width: 980, height: 620 };
export const SEAT = { w: 15, h: 13 };

const CX = FLOOR.width / 2;
const PITCH = 17;
const AISLE = 26;
const TOP = 108;
const ROW_GAP = 44;
// Each row is wider than the one in front, so the side blocks fan out from the stage.
const SPREAD = 4;
// How far the row ends bend back, as a share of the row's distance from the stage.
const BEND = 70;

const BLOCKS: Record<string, { first: number; seats: number }> = {
  L: { first: 0, seats: 15 },
  C: { first: 1, seats: 20 },
  R: { first: 2, seats: 15 },
};

export function seatPosition(s: Place): { x: number; y: number; angle: number } {
  const block = BLOCKS[s.section];
  const r = s.rowIndex;
  // From the left edge of seat 1 in L to the right edge of the last seat in R.
  const span = 49 * PITCH + SEAT.w + 2 * AISLE + 2 * SPREAD * r;
  const before = block.first === 0 ? 0 : block.first === 1 ? 15 : 35;
  const x =
    CX - span / 2 + (before + s.number - 1) * PITCH + block.first * (AISLE + SPREAD * r);
  const dx = (x + SEAT.w / 2 - CX) / CX;
  const y = TOP + r * ROW_GAP + dx * dx * BEND;
  // Every seat turns towards the middle of the stage.
  const angle = (Math.atan2(x + SEAT.w / 2 - CX, 900 + r * ROW_GAP) * 180) / Math.PI;
  return { x, y, angle };
}

// What the view-from-seat drawing needs: how far back (0 front row, 1 back row), how far
// to the side (-1 left wall, 1 right wall) and how many rows of heads are in front.
export function sightline(s: Place): { depth: number; offset: number; rowsInFront: number } {
  const { x } = seatPosition(s);
  return {
    depth: s.rowIndex / 9,
    offset: (x + SEAT.w / 2 - CX) / CX,
    rowsInFront: s.rowIndex,
  };
}

// 1 is the dearest tier. The colours live in CSS as --t1, --t2, --t3.
export function tierOf(priceCents: number): 1 | 2 | 3 {
  return priceCents >= 5800 ? 1 : priceCents >= 4200 ? 2 : 3;
}

// The 3D view leans the floor back and looks at it from a point above the stage. Near rows
// come towards the viewer and grow, so the scale that fits a column is worked out from the
// projected size of the back edge, not from the flat floor.
export const TILT_DEG = 40;
export const PERSPECTIVE = 1400;
// Half the drawn width, row letters included, and the floor's depth.
const HALF = 532;
const DEPTH = FLOOR.height;

export function hallFit(width: number, view: '3d' | 'flat'): { fit: number; height: number } {
  if (view === 'flat') {
    const fit = Math.min(1, width / (2 * HALF));
    return { fit, height: Math.ceil(DEPTH * fit) + 8 };
  }
  const t = (TILT_DEG * Math.PI) / 180;
  const s = Math.sin(t);
  // Width at the near edge: 2 * HALF * fit * P / (P - DEPTH * sin * fit) = width.
  const fit = Math.min(1, (width * PERSPECTIVE) / (2 * HALF * PERSPECTIVE + width * DEPTH * s));
  const height = (DEPTH * Math.cos(t) * fit * PERSPECTIVE) / (PERSPECTIVE - DEPTH * s * fit);
  return { fit, height: Math.ceil(height) + 8 };
}

// The same tiers from the seat's place, for a ticket, which carries a label but no price.
export function tierOfPlace(section: string, rowIndex: number): 1 | 2 | 3 {
  const front = rowIndex < 5;
  if (section === 'C') return front ? 1 : 2;
  return front ? 2 : 3;
}
