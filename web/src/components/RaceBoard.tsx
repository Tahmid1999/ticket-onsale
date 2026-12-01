'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, raceNow, startRace, type RaceStore, type RaceView } from '@/api';
import type { Socket } from 'socket.io-client';
import { pageSocket, useLiveSeats } from '@/live';
import { seatViews, type SeatView } from '@/seats';
import { RaceChart } from './RaceChart';
import { SeatMap } from './SeatMap';
import styles from './RaceBoard.module.css';

// The button names the production race. The e2e harness runs 200 bots behind the same
// label, because the page has no way to know and a fan never sees that harness.
const BOTS = 2000;

const lookOf = (s: SeatView) => s.status;

type MapProps = { showId: string; name: string; socket: Socket; doubled: RaceStore['doubled'] };

function RaceMap({ showId, name, socket, doubled }: MapProps) {
  const t = useTranslations('race');
  const live = useLiveSeats(showId, true, socket);
  const rows = live?.rows;
  const status = live?.status;
  const seats = useMemo(() => (rows && status ? seatViews(rows, status) : []), [rows, status]);
  const times = useMemo(() => new Map(doubled), [doubled]);

  return (
    <div className={styles.map}>
      {live ? (
        <SeatMap
          seats={seats}
          lookOf={lookOf}
          heading={name}
          size="small"
          timesOf={(s) => times.get(s.id)}
        />
      ) : (
        <p className={styles.muted}>{t('loadingMap')}</p>
      )}
    </div>
  );
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function RaceBoard() {
  const t = useTranslations('race');
  const format = useFormatter();
  const [view, setView] = useState<RaceView | null>(null);
  const [down, setDown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const pollNow = useRef<() => void>(() => {});
  const last = useRef<RaceView | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);

  // One socket for both maps; each `seats` message names its show.
  useEffect(() => {
    const s = pageSocket();
    setSocket(s);
    return () => {
      s.disconnect();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    let seq = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The API caches the view for a second, so polling faster than that buys nothing. Idle
    // and done still poll, slower, because anyone on the internet can start the next race.
    const tick = async () => {
      const mine = ++seq;
      clearTimeout(timer);
      let next = 5000;
      try {
        const v = await raceNow();
        if (!alive || mine !== seq) return;
        setView(v);
        setDown(false);
        if (v.state === 'running') next = 1000;
      } catch {
        if (!alive || mine !== seq) return;
        setDown(true);
      }
      timer = setTimeout(() => void tick(), next);
    };
    pollNow.current = () => void tick();
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);

  // Said once, when this tab saw the race end; a page opened on a finished race says nothing.
  useEffect(() => {
    const prev = last.current;
    last.current = view;
    if (view?.state !== 'done' || prev?.state !== 'running' || prev.raceId !== view.raceId) return;
    const { naive, real } = view.stores;
    setNote(
      t('finished', {
        naiveOver: naive.oversold,
        naiveCharged: naive.chargedForLostSeat,
        realOver: real.oversold,
        realCharged: real.chargedForLostSeat,
      }),
    );
  }, [view, t]);

  const start = async () => {
    setBusy(true);
    try {
      await startRace();
      setNote(t('started'));
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setNote(t('alreadyRunning'));
      else if (e instanceof ApiError && e.status === 429) setNote(t('tooSoon'));
      else setNote(t('network'));
    } finally {
      setBusy(false);
      pollNow.current();
    }
  };

  const race = view && view.state !== 'idle' ? view : null;
  const stores: [string, RaceStore | undefined][] = [
    [t('naive'), race?.stores.naive],
    [t('real'), race?.stores.real],
  ];
  // `+` on oversold reads as seats beyond the hall, the way the spec's sketch has it.
  // Seats and tickets both show, so the naive store's tickets are not read as more seats
  // sold: tickets = seats + oversold.
  const lines: { label: string; pick: (s: RaceStore) => number; failure?: true; plus?: true }[] = [
    { label: t('seats'), pick: (s) => s.seats },
    { label: t('tickets'), pick: (s) => s.sold },
    { label: t('oversold'), pick: (s) => s.oversold, failure: true, plus: true },
    { label: t('charged'), pick: (s) => s.chargedForLostSeat, failure: true },
  ];

  let state = t('checking');
  if (view?.state === 'idle') state = t('idle');
  if (race?.state === 'running') {
    state = t('running', { time: clock(Date.now() - Date.parse(race.startedAt)) });
  }
  if (race?.state === 'done') {
    state = t('done', {
      time: format.dateTime(new Date(race.startedAt), { hour: '2-digit', minute: '2-digit' }),
    });
  }

  return (
    <div className={styles.board}>
      <div className={styles.controls}>
        <button type="button" className="primary" onClick={start} disabled={busy}>
          {t('start', { bots: BOTS })}
        </button>
        <span className={styles.state}>{state}</span>
      </div>
      <p role="status" className={styles.note}>
        {note}
      </p>
      {down && <p className={styles.down}>{t('down')}</p>}

      <div className={styles.stores}>
        {(['naive', 'real'] as const).map((key, i) => {
          const [name, store] = stores[i];
          return (
            <section key={key} aria-label={name} className={styles.store}>
              <table className={styles.counters}>
                <caption>{name}</caption>
                <tbody>
                  {lines.map(({ label, pick, failure, plus }) => {
                    const n = store ? pick(store) : null;
                    // Above zero is a store failing a fan: the one thing on the page in red.
                    const bad = failure && n !== null && n > 0;
                    return (
                      <tr key={label}>
                        <th scope="row">{label}</th>
                        <td className={bad ? styles.bad : undefined}>
                          {n === null ? t('none') : `${plus && n > 0 ? '+' : ''}${format.number(n)}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {race && socket && (
                <RaceMap
                  key={race.stores[key].showId}
                  showId={race.stores[key].showId}
                  name={name}
                  socket={socket}
                  doubled={race.stores[key].doubled}
                />
              )}
            </section>
          );
        })}
      </div>

      {race && <RaceChart naive={race.stores.naive.timeline} real={race.stores.real.timeline} />}
    </div>
  );
}
