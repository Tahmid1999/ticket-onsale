// node load/check.mjs <showId>    prints one JSON line, exit 1 if a number that must be 0 is not
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { openDb } from './setup.mjs';

const MUST_BE_ZERO = ['sold_twice', 'paid_no_ticket', 'sold_no_ticket', 'ledger_sum'];

export const wrongNumbers = (row) => MUST_BE_ZERO.filter((k) => Number(row[k]) !== 0);

async function main(showId) {
  if (!showId) throw new Error('usage: node load/check.mjs <showId>');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  // psql's :'show' becomes a bound parameter here.
  const sql = readFileSync(new URL('./check.sql', import.meta.url), 'utf8').replaceAll(":'show'", '$1');
  const db = openDb(process.env.DATABASE_URL);
  try {
    const [row] = await db.$queryRawUnsafe(sql, showId);
    console.log(JSON.stringify(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)]))));
    const wrong = wrongNumbers(row);
    if (wrong.length) {
      console.error(`wrong: ${wrong.join(', ')}`);
      process.exitCode = 1;
    }
  } finally {
    await db.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv[2]).catch((e) => {
    console.error(e.message);
    process.exit(2);
  });
}
