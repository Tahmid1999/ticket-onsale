'use client';

import { useTranslations } from 'next-intl';
import type { RaceStore } from '@/api';
import styles from './RaceChart.module.css';

type Line = RaceStore['timeline'];

const W = 640;
const H = 200;
const PAD = { left: 38, right: 12, top: 12, bottom: 24 };
const SEATS = 500;

// Seats sold through the race, both stores, plus the naive store's tickets: the gap above
// the 500 line is the seats it sold twice. Points every 5 s from the database, so a page
// opened after the race draws the same chart as one that watched it.
export function RaceChart({ naive, real }: { naive: Line; real: Line }) {
  const t = useTranslations('race');
  const end = Math.max(5, ...naive.map((p) => p[0]), ...real.map((p) => p[0]));
  const top = Math.max(SEATS, ...naive.map((p) => p[2]));
  const x = (s: number) => PAD.left + (s / end) * (W - PAD.left - PAD.right);
  const y = (n: number) => H - PAD.bottom - (n / top) * (H - PAD.top - PAD.bottom);
  // A step line from zero at the start: counts only change when a bucket lands.
  const path = (line: Line, pick: 1 | 2) =>
    line.reduce((d, p) => `${d} H${x(p[0]).toFixed(1)} V${y(p[pick]).toFixed(1)}`, `M${x(0)} ${y(0)}`);
  const ticks = [0, Math.round(end / 2), end];

  return (
    <figure className={styles.chart}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('chart')}>
        <line className={styles.all} x1={PAD.left} x2={W - PAD.right} y1={y(SEATS)} y2={y(SEATS)} />
        <text className={styles.label} x={PAD.left + 4} y={y(SEATS) - 4}>
          {t('allSeats')}
        </text>
        <line className={styles.axis} x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} />
        {ticks.map((s) => (
          <text key={s} className={styles.tick} x={x(s)} y={H - 6} textAnchor="middle">
            {s} s
          </text>
        ))}
        <path className={styles.naiveTickets} d={path(naive, 2)} />
        <path className={styles.naive} d={path(naive, 1)} />
        <path className={styles.real} d={path(real, 1)} />
      </svg>
      <figcaption className={styles.key}>
        <span className={styles.kNaive}>{t('lineNaive')}</span>
        <span className={styles.kNaiveTickets}>{t('lineNaiveTickets')}</span>
        <span className={styles.kReal}>{t('lineReal')}</span>
      </figcaption>
    </figure>
  );
}
