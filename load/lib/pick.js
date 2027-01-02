const MAX_SEATS = 4;

// Seat rows are [id, label, status, price, door] and a label is section-row-number.
function freeRows(seats) {
  const rows = new Map();
  for (const [id, label, status] of seats) {
    if (status !== 'free') continue;
    const cut = label.lastIndexOf('-');
    const row = label.slice(0, cut);
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row).push({ id, number: Number(label.slice(cut + 1)) });
  }
  return [...rows.values()].map((r) => r.sort((a, b) => a.number - b.number));
}

function runsOf(rows, size) {
  const runs = [];
  for (const row of rows) {
    for (let i = 0; i + size <= row.length; i++) {
      const run = row.slice(i, i + size);
      if (run[size - 1].number - run[0].number === size - 1) runs.push(run);
    }
  }
  return runs;
}

export function pickSeats(seats, rng) {
  const rows = freeRows(seats);
  for (let size = 1 + Math.floor(rng() * MAX_SEATS); size > 0; size--) {
    const runs = runsOf(rows, size);
    if (runs.length) return runs[Math.floor(rng() * runs.length)].map((s) => s.id);
  }
  return null;
}

// Losing a seat to another fan is the normal case in an on-sale: look again and choose again.
export async function takeSeats({ loadSeats, hold, rng, tries = 10 }) {
  let conflicts = 0;
  while (conflicts < tries) {
    const seats = await loadSeats();
    if (!seats) return { outcome: 'error', step: 'map', conflicts };
    const ids = pickSeats(seats, rng);
    if (!ids) return { outcome: 'sold_out', conflicts };
    const res = await hold(ids);
    if (res.status === 201) return { outcome: 'held', holdId: res.body.holdId, conflicts };
    if (res.status !== 409 || res.body.error !== 'taken') {
      return { outcome: 'error', step: 'hold', status: res.status, conflicts };
    }
    conflicts++;
  }
  return { outcome: 'gave_up', conflicts };
}
