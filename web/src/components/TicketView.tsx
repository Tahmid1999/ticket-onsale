'use client';

import { useFormatter, useTranslations } from 'next-intl';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { myHold, myTickets, type Show, type Ticket } from '@/api';
import { tierOfPlace } from '@/hall';
import { parseLabel } from '@/seats';
import styles from './TicketView.module.css';

const POLL_MS = 1000;
const RETRY_MS = 5000;

type Saved = { show: Pick<Show, 'title' | 'startsAt' | 'venue'> | null; tickets: Ticket[] };

const key = (showId: string) => `tickets:${showId}`;

// localStorage can throw (private mode, blocked storage); the tickets still show from the API.
export function savedTickets(showId: string): Saved | null {
  try {
    const raw = localStorage.getItem(key(showId));
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

function save(showId: string, saved: Saved) {
  try {
    localStorage.setItem(key(showId), JSON.stringify(saved));
  } catch {}
}

type Props = {
  showId: string;
  show: Show | null;
  onDropped: () => void;
};

export function TicketView({ showId, show, onDropped }: Props) {
  const t = useTranslations('ticket');
  const tp = useTranslations('pay');
  const format = useFormatter();
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [offline, setOffline] = useState<Saved | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const dropped = useRef(onDropped);
  dropped.current = onDropped;

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let polls = 0;
    const poll = async () => {
      let wait = POLL_MS;
      try {
        let list = await myTickets(showId);
        // Every few polls, ask whether the hold is still there. Hold and tickets change in
        // one transaction, so no hold and still no tickets means the payment fell through.
        if (!list.length && ++polls % 3 === 0 && !(await myHold(showId))) {
          list = await myTickets(showId);
          if (!list.length) return alive && dropped.current();
        }
        if (!alive) return;
        if (list.length) {
          const kept = savedTickets(showId);
          save(showId, {
            show: show ? { title: show.title, startsAt: show.startsAt, venue: show.venue } : (kept?.show ?? null),
            tickets: list,
          });
          setOffline(null);
          setTickets(list);
          return;
        }
      } catch {
        if (!alive) return;
        const kept = savedTickets(showId);
        if (kept?.tickets.length) {
          setOffline(kept);
          setTickets(kept.tickets);
        }
        wait = RETRY_MS;
      }
      timer = setTimeout(poll, wait);
    };
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [showId, show]);

  const ready = !!tickets?.length;
  useEffect(() => {
    if (ready) heading.current?.focus();
  }, [ready]);

  const about = show ?? offline?.show;

  return (
    <section className={styles.view} aria-labelledby="tickets-heading">
      <h2 id="tickets-heading" ref={heading} tabIndex={-1}>
        {t('heading')}
      </h2>
      {offline && <p className={styles.offline}>{t('offline')}</p>}
      {!ready ? (
        <p className={styles.muted}>{tp('waiting')}</p>
      ) : (
        <>
          <ul className={styles.list}>
            {tickets!.map((ticket) => (
              <li key={ticket.id}>
                <TicketCard
                  ticket={ticket}
                  about={
                    about &&
                    `${about.title} · ${about.venue.name} · ${format.dateTime(new Date(about.startsAt), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}`
                  }
                />
              </li>
            ))}
          </ul>
          <p className={styles.muted}>{t('saved')}</p>
          <p className={styles.muted}>{t('signed')}</p>
        </>
      )}
    </section>
  );
}

function TicketCard({ ticket, about }: { ticket: Ticket; about: string | null | undefined }) {
  const t = useTranslations('ticket');
  const tm = useTranslations('map');
  const [src, setSrc] = useState<string | null>(null);
  const seat = parseLabel(ticket.label);
  const name = { section: seat.section, row: seat.row, number: seat.number };

  useEffect(() => {
    let alive = true;
    void QRCode.toDataURL(ticket.qr, { errorCorrectionLevel: 'M', margin: 2, width: 240 }).then(
      (url) => alive && setSrc(url),
    );
    return () => {
      alive = false;
    };
  }, [ticket.qr]);

  return (
    <article className={styles.ticket} aria-label={t('pass', name)}>
      <div className={styles.text}>
        {about && <p className={styles.about}>{about}</p>}
        <p className={styles.seat}>
          <span className={styles.chair} data-tier={tierOfPlace(seat.section, seat.rowIndex)} aria-hidden="true" />
          {t('big', name)}
        </p>
        <p className={styles.door}>{t('showAt', { door: ticket.door })}</p>
        <p className={styles.line}>{t('line', { door: ticket.door, ...name })}</p>
        <p className={styles.id}>{t('id', { id: ticket.id })}</p>
      </div>
      {/* White behind the code whatever the page colour: scanners need the contrast. */}
      <div className={styles.qr}>
        {src ? (
          // A data URL from the qrcode package; next/image has nothing to optimise here.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} width={200} height={200} alt={t('qr', { seat: tm('short', name) })} />
        ) : (
          <div className={styles.qrSpace} />
        )}
      </div>
    </article>
  );
}
