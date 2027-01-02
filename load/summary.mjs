// node load/summary.mjs <k6.json> <stats.csv> <check.json>    prints markdown
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TRENDS = [
  ['queue_wait', 'queue wait (ms)'],
  ['hold_ms', 'hold request (ms)'],
  ['pay_ms', 'pay to ticket (ms)'],
  ['diff_lag', 'socket diff lag (ms)'],
  ['push_gap', 'between two queue pushes (ms)'],
];
const COUNTS = [
  ['bought', 'fans who got tickets'],
  ['abandoned', 'fans who walked away'],
  ['declined', 'payments the stub dropped'],
  ['gave_up', 'fans who gave up after conflicts'],
  ['not_admitted', 'fans never admitted'],
  ['hold_conflicts', 'hold conflicts'],
  ['errors', 'errors'],
];
const CHECKS = [
  ['seats_sold', 'seats sold'],
  ['sold_twice', 'seats sold twice'],
  ['paid_no_ticket', 'payments with no ticket'],
  ['sold_no_ticket', 'sold seats with no ticket'],
  ['ledger_sum', 'ledger sum (cents)'],
  ['in_flight', 'still in flight'],
];

export function peaks(csv) {
  const out = new Map();
  for (const line of csv.trim().split(/\r?\n/).slice(1)) {
    const [, source, metric, value] = line.split(',');
    const key = `${source} ${metric}`;
    out.set(key, Math.max(Number(value), out.get(key) ?? 0));
  }
  return out;
}

const table = (head, rows) =>
  [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

export function summarize(k6, csv, check) {
  // --summary-export puts the numbers on the metric itself, handleSummary under `values`.
  const metric = (name) => k6.metrics[name]?.values ?? k6.metrics[name];
  const ms = (v) => (v === undefined ? '-' : String(Math.round(v)));
  const times = TRENDS.map(([name, title]) => [
    title,
    ...['med', 'p(95)', 'p(99)', 'max'].map((s) => ms(metric(name)?.[s])),
  ]);
  const soldOut = metric('sold_out_at')?.min;
  const counts = COUNTS.map(([name, title]) => [title, metric(name)?.count ?? 0]);
  for (const name of Object.keys(k6.metrics)) {
    const step = /^errors\{step:(\w+)\}$/.exec(name)?.[1];
    if (step && metric(name).count) counts.push([`errors at ${step}`, metric(name).count]);
  }
  counts.push(['first sold out after (s)', soldOut === undefined ? '-' : (soldOut / 1000).toFixed(1)]);
  return [
    table(['time', 'p50', 'p95', 'p99', 'max'], times),
    table(['fans', 'count'], counts),
    table(['database after the run', 'value'], CHECKS.map(([k, title]) => [title, check[k]])),
    table(['source', 'metric', 'peak'], [...peaks(csv)].map(([k, v]) => [...k.split(' '), v])),
  ].join('\n\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [k6, csv, check] = process.argv.slice(2);
  if (!check) {
    console.error('usage: node load/summary.mjs <k6.json> <stats.csv> <check.json>');
    process.exit(2);
  }
  const read = (path) => readFileSync(path, 'utf8');
  console.log(summarize(JSON.parse(read(k6)), read(csv), JSON.parse(read(check))));
}
