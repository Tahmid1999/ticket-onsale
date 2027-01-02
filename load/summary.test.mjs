import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wrongNumbers } from './check.mjs';
import { assertSafeDatabase, theatreSeats } from './setup.mjs';
import { peaks, summarize } from './summary.mjs';

const k6 = {
  metrics: {
    queue_wait: { avg: 900, med: 800, 'p(95)': 2000, 'p(99)': 2500, max: 3000 },
    hold_ms: { values: { avg: 20, med: 15.4, 'p(95)': 60, 'p(99)': 90, max: 120 } },
    push_gap: { avg: 1100, med: 1000, 'p(95)': 1800, 'p(99)': 2600, max: 4000 },
    sold_out_at: { min: 41250, max: 50000 },
    bought: { count: 44 },
    errors: { count: 2 },
    'errors{step:hold}': { count: 2 },
    'errors{step:pay}': { count: 0 },
  },
};

const csv = [
  'time,source,metric,value',
  '1,api1,cpu_pct,20',
  '3,api1,cpu_pct,80.5',
  '3,postgres,lock_waits,4',
  '3,redis,ops_per_sec,1500',
  '',
].join('\n');

const check = { seats_sold: 500, sold_twice: 0, paid_no_ticket: 0, sold_no_ticket: 0, ledger_sum: 0, in_flight: 0 };

test('keeps the highest sample of each source and metric', () => {
  assert.equal(peaks(csv).get('api1 cpu_pct'), 80.5);
});

test('builds the tables from the three inputs', () => {
  const out = summarize(k6, csv, check);
  assert.match(out, /\| hold request \(ms\) \| 15 \| 60 \| 90 \| 120 \|/);
  assert.match(out, /\| between two queue pushes \(ms\) \| 1000 \| 1800 \| 2600 \| 4000 \|/);
  assert.match(out, /\| socket diff lag \(ms\) \| - \| - \| - \| - \|/);
  assert.match(out, /\| first sold out after \(s\) \| 41\.3 \|/);
  assert.match(out, /\| errors at hold \| 2 \|/);
  assert.doesNotMatch(out, /errors at pay/);
  assert.match(out, /\| seats sold twice \| 0 \|/);
  assert.match(out, /\| api1 \| cpu_pct \| 80\.5 \|/);
});

test('every number that should be zero is reported when it is not', () => {
  assert.deepEqual(wrongNumbers(check), []);
  assert.deepEqual(wrongNumbers({ ...check, sold_twice: 1n, ledger_sum: -5n }), [
    'sold_twice',
    'ledger_sum',
  ]);
});

test('only a local database is touched without --i-mean-it', () => {
  assertSafeDatabase('postgresql://u:p@localhost:5432/t', false);
  assertSafeDatabase('postgresql://u:p@postgres:5432/t', true);
  assert.throws(() => assertSafeDatabase('postgresql://u:p@postgres:5432/t', false), /--i-mean-it/);
});

test('the load show has 500 seats with unique labels', () => {
  const seats = theatreSeats();
  assert.equal(seats.length, 500);
  assert.equal(new Set(seats.map((s) => s.label)).size, 500);
});
