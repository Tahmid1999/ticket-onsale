'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useSeatNames } from '@/seat-names';
import { gridRows, SECTIONS, type SeatLook, type SeatView } from '@/seats';
import styles from './SeatMap.module.css';

type Props = {
  seats: SeatView[];
  lookOf: (seat: SeatView) => SeatLook;
  // Without it the map is read-only: still walkable with the keyboard, nothing to pick.
  onToggle?: (seat: SeatView) => void;
  // Set when the map replaces something the fan was on (the queue), so focus lands here
  // instead of falling back to the top of the page.
  focusHeading?: boolean;
  heading?: string;
};

const LEGEND: SeatLook[] = ['free', 'picked', 'held', 'yours', 'paying', 'sold'];
// Nothing on a read-only map is the viewer's, so picked and yours never show.
const WATCH_LEGEND: SeatLook[] = ['free', 'held', 'paying', 'sold'];

export function SeatMap({ seats, lookOf, onToggle, focusHeading, heading: title }: Props) {
  const t = useTranslations('map');
  const states = onToggle ? 'state' : 'watch';
  const names = useSeatNames();
  const helpId = useId();
  const rows = useMemo(() => gridRows(seats), [seats]);
  const [at, setAt] = useState({ r: 0, c: 0 });
  const [hover, setHover] = useState<SeatView | null>(null);
  const cells = useRef(new Map<string, HTMLDivElement>());
  const scroller = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading]);

  // On a phone only a slice of the hall fits; start on the centre block, not the left wall.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, []);

  const move = (r: number, c: number) => {
    const row = Math.min(Math.max(r, 0), rows.length - 1);
    const col = Math.min(Math.max(c, 0), rows[row].length - 1);
    setAt({ r: row, c: col });
    cells.current.get(`${row}:${col}`)?.focus();
  };

  const onKey = (e: KeyboardEvent, r: number, c: number, seat: SeatView) => {
    const last = rows[r].length - 1;
    const keys: Record<string, () => void> = {
      ArrowLeft: () => move(r, c - 1),
      ArrowRight: () => move(r, c + 1),
      ArrowUp: () => move(r - 1, c),
      ArrowDown: () => move(r + 1, c),
      Home: () => move(e.ctrlKey ? 0 : r, 0),
      End: () => move(e.ctrlKey ? rows.length - 1 : r, last),
      Enter: () => onToggle?.(seat),
      ' ': () => onToggle?.(seat),
    };
    const run = keys[e.key];
    if (!run) return;
    e.preventDefault();
    run();
  };

  const focusedSeat = rows[at.r]?.[at.c];
  const shown = hover ?? focusedSeat;

  return (
    <div className={styles.wrap}>
      <h2 ref={heading} tabIndex={-1} className={styles.heading}>
        {title ?? t('heading')}
      </h2>
      <div className={styles.scroll} ref={scroller}>
        <div className={styles.stage}>{t('stage')}</div>
        <div className={styles.sections} aria-hidden="true">
          {SECTIONS.map((s) => (
            <span key={s.id} className={styles[`w${s.seats}`]}>
              {t('section', { section: s.id, door: s.door })}
            </span>
          ))}
        </div>
        <div
          role="grid"
          aria-label={t('label')}
          aria-describedby={helpId}
          aria-readonly={onToggle ? undefined : true}
          aria-multiselectable={onToggle ? true : undefined}
          className={styles.grid}
          onMouseLeave={() => setHover(null)}
        >
          {rows.map((row, r) => (
            <div role="row" key={r} className={styles.row}>
              <span role="rowheader" aria-label={t('row', { row: row[0]?.row })} className={styles.rowName}>
                {row[0]?.row}
              </span>
              {row.map((seat, c) => {
                const look = lookOf(seat);
                const open = look === 'free' || look === 'picked';
                return (
                  <div
                    key={seat.id}
                    ref={(el) => {
                      if (el) cells.current.set(`${r}:${c}`, el);
                      else cells.current.delete(`${r}:${c}`);
                    }}
                    role="gridcell"
                    tabIndex={r === at.r && c === at.c ? 0 : -1}
                    aria-label={names.full(seat, look, states)}
                    aria-selected={onToggle && open ? look === 'picked' : undefined}
                    aria-disabled={onToggle && !open ? true : undefined}
                    className={`${styles.seat} ${styles[look]} ${seat.number === 1 && c > 0 ? styles.aisle : ''}`}
                    onClick={() => {
                      setAt({ r, c });
                      onToggle?.(seat);
                    }}
                    onFocus={() => setAt({ r, c })}
                    onKeyDown={(e) => onKey(e, r, c, seat)}
                    onMouseEnter={() => setHover(seat)}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p id={helpId} className={styles.help}>
        {t(onToggle ? 'help' : 'helpWatch')}
      </p>
      <p className={styles.readout} aria-hidden="true">
        {shown ? names.full(shown, lookOf(shown), states) : ' '}
      </p>
      <ul className={styles.legend} aria-label={t('legend')}>
        {(onToggle ? LEGEND : WATCH_LEGEND).map((look) => (
          <li key={look}>
            <span className={`${styles.seat} ${styles[look]} ${styles.key}`} aria-hidden="true" />
            {t(`${states}.${look}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}
