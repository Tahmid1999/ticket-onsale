import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickSeats, takeSeats } from './pick.js';

const seat = (row, n, status = 'free') => [`${row}${n}`, `C-${row}-${String(n).padStart(2, '0')}`, status, 4200, 2];

// Returns the given values in turn, then repeats the last one.
const fixed = (...values) => () => (values.length > 1 ? values.shift() : values[0]);

test('takes the wanted number of adjacent free seats in one row', () => {
  const map = [seat(1, 1), seat(1, 2, 'sold'), seat(1, 3), seat(1, 4), seat(2, 5)];
  assert.deepEqual(pickSeats(map, fixed(0.3, 0)), ['13', '14']);
});

test('asks for fewer seats when no run is long enough', () => {
  const map = [seat(1, 1), seat(1, 3), seat(2, 2)];
  assert.deepEqual(pickSeats(map, fixed(0.99, 0)), ['11']);
});

test('nothing free means nothing to pick', () => {
  assert.equal(pickSeats([seat(1, 1, 'held'), seat(1, 2, 'sold')], fixed(0)), null);
});

const answers = (...list) => async () => list.shift();

test('chooses again from a fresh map after a conflict', async () => {
  const maps = [[seat(1, 1)], [seat(1, 1, 'held'), seat(1, 2)]];
  const asked = [];
  const out = await takeSeats({
    loadSeats: async () => maps.shift(),
    hold: async (ids) => {
      asked.push(ids);
      return asked.length === 1
        ? { status: 409, body: { error: 'taken' } }
        : { status: 201, body: { holdId: 'h1' } };
    },
    rng: fixed(0),
  });
  assert.deepEqual(asked, [['11'], ['12']]);
  assert.deepEqual(out, { outcome: 'held', holdId: 'h1', conflicts: 1 });
});

test('gives up when the map is sold out', async () => {
  const out = await takeSeats({
    loadSeats: answers([seat(1, 1)], [seat(1, 1, 'sold')]),
    hold: async () => ({ status: 409, body: { error: 'taken' } }),
    rng: fixed(0),
  });
  assert.deepEqual(out, { outcome: 'sold_out', conflicts: 1 });
});

test('stops after the last try', async () => {
  const out = await takeSeats({
    loadSeats: async () => [seat(1, 1)],
    hold: async () => ({ status: 409, body: { error: 'taken' } }),
    rng: fixed(0),
    tries: 3,
  });
  assert.deepEqual(out, { outcome: 'gave_up', conflicts: 3 });
});

test('any other refusal is an error, and so is a map that did not load', async () => {
  const refused = await takeSeats({
    loadSeats: async () => [seat(1, 1)],
    hold: async () => ({ status: 401, body: {} }),
    rng: fixed(0),
  });
  assert.deepEqual(refused, { outcome: 'error', step: 'hold', status: 401, conflicts: 0 });
  const noMap = await takeSeats({ loadSeats: async () => null, hold: async () => {}, rng: fixed(0) });
  assert.deepEqual(noMap, { outcome: 'error', step: 'map', conflicts: 0 });
});
