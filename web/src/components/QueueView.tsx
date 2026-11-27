'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ApiError, joinQueue, queueMe } from '@/api';
import { liveSocket, watchShow } from '@/live';
import styles from './QueueView.module.css';

// Also the heartbeat: the API drops a place that goes two minutes without a poll.
const POLL_MS = 3000;

type Props = {
  showId: string;
  onSaleAt: string;
  // Set when the fan was sent back here from the map, so focus does not drop to the page.
  focusHeading?: boolean;
  onAdmitted: (pass: string) => void;
};

export function QueueView({ showId, onSaleAt, focusHeading, onAdmitted }: Props) {
  const t = useTranslations('queue');
  const format = useFormatter();
  const [wait, setWait] = useState<{ ahead: number; etaSec: number } | null>(null);
  const [dropped, setDropped] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const admitted = useRef(onAdmitted);
  admitted.current = onAdmitted;

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The socket and the poll can both deliver the pass; only the first one counts.
    let done = false;
    const admit = (pass: string) => {
      if (done || !alive) return;
      done = true;
      admitted.current(pass);
    };

    const s = liveSocket();
    const onQueue = (m: { position: number; etaSec: number }) =>
      setWait({ ahead: m.position - 1, etaSec: m.etaSec });
    const onPass = (m: { pass: string }) => admit(m.pass);
    s.on('queue', onQueue);
    s.on('admitted', onPass);
    const stop = watchShow(showId, () => {});

    const poll = async () => {
      try {
        const me = await queueMe(showId);
        if (!alive) return;
        if (me.state === 'admitted') return admit(me.pass);
        setWait({ ahead: me.aheadOf, etaSec: me.etaSec });
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return alive && setDropped(true);
      }
      if (alive) timer = setTimeout(poll, POLL_MS);
    };
    joinQueue(showId).then(poll, () => alive && (timer = setTimeout(poll, POLL_MS)));

    return () => {
      alive = false;
      clearTimeout(timer);
      s.off('queue', onQueue);
      s.off('admitted', onPass);
      stop();
    };
  }, [showId, attempt]);

  useEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading]);

  const presale = new Date(onSaleAt).getTime() > Date.now();
  const eta = (sec: number) =>
    sec < 60 ? t('etaSoon') : t('etaMin', { min: Math.round(sec / 60) });

  return (
    <section className={styles.queue} aria-labelledby="queue-heading">
      <h2 id="queue-heading" ref={heading} tabIndex={-1}>
        {t('heading')}
      </h2>
      {dropped ? (
        <>
          <p>{t('dropped')}</p>
          <button
            type="button"
            className="primary"
            onClick={() => {
              setDropped(false);
              setWait(null);
              setAttempt((n) => n + 1);
            }}
          >
            {t('rejoin')}
          </button>
        </>
      ) : (
        <>
          <p className={styles.line}>
            {!wait
              ? t('joining')
              : presale
                ? t('linePresale', { ahead: wait.ahead })
                : wait.ahead === 0
                  ? t('front')
                  : t('line', { ahead: wait.ahead, eta: eta(wait.etaSec) })}
          </p>
          {presale && (
            <p>
              {t('presale', {
                time: format.dateTime(new Date(onSaleAt), { dateStyle: 'medium', timeStyle: 'short' }),
              })}
            </p>
          )}
          <p className={styles.muted}>{t('keepOpen')}</p>
        </>
      )}
    </section>
  );
}
