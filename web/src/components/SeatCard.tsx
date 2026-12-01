'use client';

import { useTranslations } from 'next-intl';
import { useLayoutEffect, useRef, useState } from 'react';
import { useSeatNames } from '@/seat-names';
import { SECTIONS, type SeatLook, type SeatView as Seat } from '@/seats';
import { SeatView } from './SeatView';
import styles from './SeatCard.module.css';

type Props = {
  seat: Seat;
  look: SeatLook;
  // The seat's box on screen; null renders the card in place (inside the phone sheet).
  anchor?: DOMRect | null;
};

const GAP = 10;

// What a seat is before it is picked. Hidden from screen readers: the seat's own name
// already says all of it, and saying it twice would be noise.
export function SeatCard({ seat, look, anchor }: Props) {
  const t = useTranslations();
  const names = useSeatNames();
  const card = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const width = SECTIONS.find((s) => s.id === seat.section)?.seats ?? 0;
  const aisle = Math.min(seat.number - 1, width - seat.number);

  // Above the seat, kept inside the window; below it when there is no room above.
  useLayoutEffect(() => {
    const el = card.current;
    if (!anchor || !el) return setPlace(null);
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - w - 8, anchor.left + anchor.width / 2 - w / 2));
    const top = anchor.top - h - GAP < 8 ? anchor.bottom + GAP : anchor.top - h - GAP;
    setPlace({ left, top });
  }, [anchor, seat.id]);

  return (
    <div
      ref={card}
      aria-hidden="true"
      data-testid="seat-card"
      className={`${styles.card} ${anchor ? styles.floating : ''}`}
      style={anchor ? { left: place?.left ?? -9999, top: place?.top ?? 0 } : undefined}
    >
      <div className={styles.top}>
        <span className={styles.where}>
          {t('card.where', { section: seat.section, row: seat.row, number: seat.number })}
        </span>
        <span className={styles.price}>{names.money(seat.priceCents)}</span>
      </div>
      <div className={styles.sub}>
        {t('card.door', { door: seat.door })} · {t('card.aisle', { count: aisle })}
        <span className={`${styles.state} ${styles[look]}`}>{t(`map.state.${look}`)}</span>
      </div>
      <SeatView seat={seat} />
      <div className={styles.caption}>{t('card.view')}</div>
    </div>
  );
}
