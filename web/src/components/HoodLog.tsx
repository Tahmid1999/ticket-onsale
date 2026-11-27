'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { API_URL } from '@/api';
import styles from './HoodLog.module.css';

type Row = { n: number; at: string; kind: string; show?: string; detail: Record<string, unknown> };

const MAX_ROWS = 500;
// Many events a second would mean hundreds of re-renders; the list is repainted at most
// this often however fast they arrive.
const FLUSH_MS = 250;

const BAD = /(failed|lost|refused)$/;

export function HoodLog() {
  const t = useTranslations('hood');
  const format = useFormatter();
  const [rows, setRows] = useState<Row[]>([]);
  const [paused, setPaused] = useState(false);
  const [missed, setMissed] = useState(0);
  const [connected, setConnected] = useState(false);
  const all = useRef<Row[]>([]);
  const next = useRef(0);
  const dirty = useRef(false);
  const pausedRef = useRef(false);
  const pausedAt = useRef(0);

  useEffect(() => {
    const source = new EventSource(`${API_URL}/hood/stream`);
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    source.onmessage = (m: MessageEvent<string>) => {
      const e = JSON.parse(m.data) as Omit<Row, 'n'>;
      all.current = [{ ...e, n: next.current++ }, ...all.current].slice(0, MAX_ROWS);
      dirty.current = true;
    };
    const timer = setInterval(() => {
      if (pausedRef.current) setMissed(next.current - pausedAt.current);
      else if (dirty.current) {
        dirty.current = false;
        setRows(all.current);
      }
    }, FLUSH_MS);
    return () => {
      source.close();
      clearInterval(timer);
    };
  }, []);

  function toggle() {
    pausedRef.current = !paused;
    pausedAt.current = next.current;
    setMissed(0);
    if (paused) {
      dirty.current = false;
      setRows(all.current);
    }
    setPaused(!paused);
  }

  function clear() {
    all.current = [];
    dirty.current = false;
    setRows([]);
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>{t('title')}</h1>
      <p className={styles.intro}>{t('intro')}</p>
      <div className={styles.bar}>
        <button type="button" onClick={toggle}>
          {paused ? t('resume') : t('pause')}
        </button>
        <button type="button" onClick={clear}>
          {t('clear')}
        </button>
        <span role="status" className={styles.status}>
          {paused ? t('paused', { n: missed }) : connected ? t('connected') : t('reconnecting')}
        </span>
        <span className={styles.status}>{t('count', { n: rows.length })}</span>
      </div>
      <table className={styles.table} aria-label={t('table')}>
        <thead>
          <tr>
            <th scope="col">{t('col.time')}</th>
            <th scope="col">{t('col.kind')}</th>
            <th scope="col">{t('col.show')}</th>
            <th scope="col">{t('col.detail')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.n}>
              <td>{format.dateTime(new Date(r.at), { timeStyle: 'medium' })}</td>
              <td className={BAD.test(r.kind) ? styles.bad : undefined}>{r.kind}</td>
              <td title={r.show}>{r.show ? r.show.slice(-6) : '–'}</td>
              <td>
                {Object.entries(r.detail)
                  .map(([k, v]) => `${k}=${String(v)}`)
                  .join(' ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className={styles.empty}>{t('waiting')}</p>}
    </div>
  );
}
