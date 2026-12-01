'use client';

import { useTranslations } from 'next-intl';
import {
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type SyntheticEvent,
} from 'react';
import { FLOOR, hallFit, PERSPECTIVE, seatPosition, TILT_DEG, tierOf } from '@/hall';
import { PHONE, useMedia } from '@/media';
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
  // Race halls: no view switch of their own, they follow the one the fan last chose.
  size?: 'full' | 'small';
  // The seat the fan is looking at (hover, keyboard focus or a tap), with its element so a
  // card can be placed next to it; null when they look away.
  onSeatFocus?: (seat: SeatView | null, el: HTMLElement | null, how?: 'touch' | 'mouse' | 'keyboard') => void;
  // Tickets on a seat, for the race's naive store, which can sell one seat twice.
  timesOf?: (seat: SeatView) => number | undefined;
};

type View = '3d' | 'flat';
type Zoom = 'hall' | 'L' | 'C' | 'R';
// Zoomed into a block, the floor is drawn top-down at this scale: 17 px seat pitch becomes
// 25.5 px, a finger apart (WCAG 2.2's 24 px). Top-down because in 3D the far rows of a
// block would be smaller than that.
const ZOOM = 1.5;
// Room left of the floor for the row letters.
const EDGE = 30;

const LEGEND: SeatLook[] = ['free', 'picked', 'held', 'yours', 'paying', 'sold'];
// Nothing on a read-only map is the viewer's, so picked and yours never show.
const WATCH_LEGEND: SeatLook[] = ['free', 'held', 'paying', 'sold'];
const VIEW_KEY = 'hall:view';
const PULSE_MS = 1200;
const RECENT_MS = 60_000;
// A seat someone else took: it was open to this fan and now it is not, without this fan
// doing it (this fan's own hold shows as yours, never as held).
const OPEN: SeatLook[] = ['free', 'picked'];
const TAKEN: SeatLook[] = ['held', 'paying', 'sold'];

function storedView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'flat' ? 'flat' : '3d';
  } catch {
    return '3d';
  }
}

export function SeatMap({
  seats,
  lookOf,
  onToggle,
  focusHeading,
  heading: title,
  size = 'full',
  onSeatFocus,
  timesOf,
}: Props) {
  const t = useTranslations('map');
  const states = onToggle ? 'state' : 'watch';
  const names = useSeatNames();
  const helpId = useId();
  const rows = useMemo(() => gridRows(seats), [seats]);
  const [at, setAt] = useState({ r: 0, c: 0 });
  const [hover, setHover] = useState<SeatView | null>(null);
  const [view, setView] = useState<View>('3d');
  const [zoom, setZoom] = useState<Zoom>('hall');
  // Zoom is a phone's tool and its buttons only show on one; a phone turned wide must not be
  // left zoomed with no way back.
  const phone = useMedia(PHONE);
  useEffect(() => {
    if (!phone) setZoom('hall');
  }, [phone]);
  const [width, setWidth] = useState(1064);
  // Set for the length of the lean animation only: a resize must not animate the floor.
  const [moving, setMoving] = useState(false);
  const cells = useRef(new Map<string, HTMLDivElement>());
  const heading = useRef<HTMLHeadingElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // A tapped seat keeps its card until the next tap; a hovered one only while hovered.
  const pointer = useRef('mouse');
  const lastLook = useRef(new Map<string, SeatLook>());
  const [pulsing, setPulsing] = useState<ReadonlySet<string>>(new Set());
  const [taken, setTaken] = useState<number[]>([]);
  const [now, setNow] = useState(0);

  // lookOf changes with the picks as well as with the seats, so both are the trigger.
  useEffect(() => {
    const fresh: string[] = [];
    for (const s of seats) {
      const look = lookOf(s);
      const was = lastLook.current.get(s.id);
      if (was && OPEN.includes(was) && TAKEN.includes(look)) fresh.push(s.id);
      lastLook.current.set(s.id, look);
    }
    // Not on the race halls: hundreds of seats change there in a second, and a ring on each
    // was paint the page could not afford.
    if (!fresh.length || size === 'small') return;
    const at = Date.now();
    setPulsing((p) => new Set([...p, ...fresh]));
    setTaken((t) => [...t.filter((x) => x > at - RECENT_MS), ...fresh.map(() => at)]);
    setNow(at);
    setTimeout(
      () => setPulsing((p) => new Set([...p].filter((id) => !fresh.includes(id)))),
      PULSE_MS,
    );
  }, [seats, lookOf, size]);

  // The count is for the last minute, so it has to run down on its own.
  useEffect(() => {
    if (!taken.length) return;
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, [taken.length]);
  const recent = taken.filter((x) => x > now - RECENT_MS).length;

  useEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading]);

  // Read after mount: the server render has no storage, and both renders must match.
  useEffect(() => setView(storedView()), []);

  // The whole hall always fits the column, so nothing on the page scrolls sideways. Measured
  // before the first paint, so the floor never shows at the wrong size.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const choose = (v: View) => {
    if (v === view) return;
    setMoving(true);
    setTimeout(() => setMoving(false), 600);
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {}
  };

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

  // Every cell gets the same function, so a cell whose seat did not change is not rendered
  // again; it reaches the latest state through the ref.
  const latest = useRef<(kind: CellEvent, r: number, c: number, e: SyntheticEvent<HTMLDivElement>) => void>(
    () => {},
  );
  latest.current = (kind, r, c, e) => {
    const seat = rows[r]?.[c];
    if (!seat) return;
    const el = e.currentTarget;
    if (kind === 'down') pointer.current = (e as unknown as PointerEvent<HTMLDivElement>).pointerType;
    if (kind === 'click') {
      setAt({ r, c });
      onToggle?.(seat);
      if (pointer.current === 'touch') onSeatFocus?.(seat, el, 'touch');
    }
    if (kind === 'focus') {
      setAt({ r, c });
      // A touch focuses on the way down; the click that follows does the rest, and
      // anything that opens now would sit under the finger.
      if (pointer.current !== 'touch') onSeatFocus?.(seat, el, pointer.current === 'keyboard' ? 'keyboard' : 'mouse');
    }
    if (kind === 'key') {
      pointer.current = 'keyboard';
      onKey(e as unknown as KeyboardEvent, r, c, seat);
    }
    if (kind === 'enter') {
      setHover(seat);
      if (pointer.current !== 'touch') onSeatFocus?.(seat, el, 'mouse');
    }
  };
  const on = useMemo<CellHandlers>(
    () => ({
      event: (kind, r, c, e) => latest.current(kind, r, c, e),
      ref: (r, c, el) => {
        if (el) cells.current.set(`${r}:${c}`, el);
        else cells.current.delete(`${r}:${c}`);
      },
    }),
    [],
  );

  const focusedSeat = rows[at.r]?.[at.c];
  const shown = hover ?? focusedSeat;
  const zoomed = zoom !== 'hall';
  const shown3d = view === '3d' && !zoomed;
  const { fit, height: fitHeight } = hallFit(width, shown3d ? '3d' : 'flat');
  const height = zoomed ? Math.ceil(FLOOR.height * ZOOM) + 8 : fitHeight;

  // A zoomed block opens centred in its frame; the fan swipes from there.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || zoom === 'hall') return;
    const mid = seatPosition({ section: zoom, rowIndex: 4, number: zoom === 'C' ? 10 : 8 });
    el.scrollLeft = (EDGE + mid.x) * ZOOM - el.clientWidth / 2;
  }, [zoom]);

  return (
    <div className={`${styles.wrap} ${size === 'small' ? styles.small : ''}`}>
      <h2 ref={heading} tabIndex={-1} className={styles.heading}>
        {title ?? t('heading')}
      </h2>
      {size === 'full' && (
        <div className={styles.zoom} role="group" aria-label={t('zoom')}>
          {(['hall', 'L', 'C', 'R'] as const).map((z) => (
            <button key={z} type="button" aria-pressed={zoom === z} onClick={() => setZoom(z)}>
              {z === 'hall' ? t('wholeHall') : z}
            </button>
          ))}
        </div>
      )}
      <div
        ref={box}
        data-testid="hall-frame"
        className={`${styles.hall} ${shown3d ? styles.tilt : styles.flat} ${zoomed ? styles.zoomed : ''} ${moving ? styles.moving : ''}`}
        style={{
          height,
          ['--fit' as string]: fit,
          ['--zoom' as string]: ZOOM,
          ['--edge' as string]: `${EDGE}px`,
          ['--tilt' as string]: `${TILT_DEG}deg`,
          ['--perspective' as string]: `${PERSPECTIVE}px`,
        }}
        onMouseLeave={() => {
          setHover(null);
          if (pointer.current !== 'touch') onSeatFocus?.(null, null);
        }}
      >
        {zoomed && <div className={styles.sizer} aria-hidden="true" />}
        <div className={styles.floor}>
          <div className={styles.stage}>{t('stage')}</div>
          {SECTIONS.map((s) => {
            const first = seatPosition({ section: s.id, rowIndex: 0, number: 1 });
            const last = seatPosition({ section: s.id, rowIndex: 0, number: s.seats });
            return (
              <span
                key={s.id}
                aria-hidden="true"
                className={styles.section}
                style={{ left: first.x, width: last.x - first.x + 15, top: Math.min(first.y, last.y) - 24 }}
              >
                {t('section', { section: s.id, door: s.door })}
              </span>
            );
          })}
          <div
            role="grid"
            aria-label={t('label')}
            aria-describedby={helpId}
            aria-readonly={onToggle ? undefined : true}
            aria-multiselectable={onToggle ? true : undefined}
            className={styles.grid}
            onBlur={(e) => {
              const into = e.relatedTarget as Node | null;
              if (pointer.current !== 'touch' && !e.currentTarget.contains(into)) onSeatFocus?.(null, null);
            }}
          >
            {rows.map((row, r) => {
              const left = row[0] && seatPosition(row[0]);
              const right = row.at(-1) && seatPosition(row.at(-1)!);
              return (
                <div role="row" key={r} className={styles.row}>
                  <span
                    role="rowheader"
                    aria-label={t('row', { row: row[0]?.row })}
                    className={styles.rowName}
                    style={left && { left: left.x - 26, top: left.y }}
                  >
                    {row[0]?.row}
                  </span>
                  {row.map((seat, c) => {
                    const look = lookOf(seat);
                    return (
                      <Cell
                        key={seat.id}
                        seat={seat}
                        priceCents={seat.priceCents}
                        look={look}
                        states={states}
                        times={timesOf?.(seat) ?? 1}
                        tab={r === at.r && c === at.c}
                        pickable={!!onToggle}
                        pulse={pulsing.has(seat.id)}
                        r={r}
                        c={c}
                        on={on}
                      />
                    );
                  })}
                  <span
                    aria-hidden="true"
                    className={styles.rowName}
                    style={right && { left: right.x + 26, top: right.y }}
                  >
                    {row[0]?.row}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <p id={helpId} className={styles.help}>
        {t(onToggle ? 'help' : 'helpWatch')}
      </p>
      <p className={styles.readout} aria-hidden="true">
        {shown ? names.full(shown, lookOf(shown), states) : ' '}
      </p>
      <div className={styles.under}>
        <ul className={styles.legend} aria-label={t('legend')}>
          {(onToggle ? LEGEND : WATCH_LEGEND).map((look) => (
            <li key={look}>
              <span className={`${styles.seat} ${styles[look]} ${styles.key}`} data-tier={2} aria-hidden="true" />
              {t(`${states}.${look}`)}
            </li>
          ))}
        </ul>
        {recent > 0 && (
          <p className={styles.taken} data-testid="taken-recently" aria-live="polite">
            {t('takenRecently', { count: recent })}
          </p>
        )}
        {size === 'full' && !zoomed && (
          <div className={styles.views} role="group" aria-label={t('view')}>
            {(['3d', 'flat'] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => choose(v)}>
                {t(v === '3d' ? 'view3d' : 'viewFlat')}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

type CellEvent = 'down' | 'click' | 'focus' | 'key' | 'enter';
type CellHandlers = {
  event: (kind: CellEvent, r: number, c: number, e: SyntheticEvent<HTMLDivElement>) => void;
  ref: (r: number, c: number, el: HTMLDivElement | null) => void;
};
type CellProps = {
  seat: SeatView;
  // The seat object is rebuilt on every live update; these are what decide whether the
  // cell looks or reads any different, so memo compares them and not the object.
  priceCents: number;
  look: SeatLook;
  states: 'state' | 'watch';
  times: number;
  tab: boolean;
  pickable: boolean;
  pulse: boolean;
  r: number;
  c: number;
  on: CellHandlers;
};

// One seat. A live update changes a handful of seats out of 1,000 on the race page, and
// rendering all of them again (each with its spoken name) cost frames on a slow phone.
const Cell = memo(
  function Cell({ seat, look, states, times, tab, pickable, pulse, r, c, on }: CellProps) {
    const names = useSeatNames();
    const p = seatPosition(seat);
    const open = look === 'free' || look === 'picked';
    return (
      <div
        ref={(el) => on.ref(r, c, el)}
        role="gridcell"
        tabIndex={tab ? 0 : -1}
        aria-label={names.full(seat, look, states, times)}
        aria-selected={pickable && open ? look === 'picked' : undefined}
        aria-disabled={pickable && !open ? true : undefined}
        data-tier={tierOf(seat.priceCents)}
        data-pulse={pulse ? '' : undefined}
        data-times={times > 1 ? times : undefined}
        className={`${styles.seat} ${styles[look]} ${times > 1 ? styles.doubled : ''}`}
        style={{ left: p.x, top: p.y, transform: `rotateZ(${p.angle.toFixed(2)}deg)` }}
        onPointerDown={(e) => on.event('down', r, c, e)}
        onClick={(e) => on.event('click', r, c, e)}
        onFocus={(e) => on.event('focus', r, c, e)}
        onKeyDown={(e) => on.event('key', r, c, e)}
        onMouseEnter={(e) => on.event('enter', r, c, e)}
      />
    );
  },
  (a, b) =>
    a.seat.id === b.seat.id &&
    a.priceCents === b.priceCents &&
    a.look === b.look &&
    a.states === b.states &&
    a.times === b.times &&
    a.tab === b.tab &&
    a.pickable === b.pickable &&
    a.pulse === b.pulse &&
    a.r === b.r &&
    a.c === b.c &&
    a.on === b.on,
);
