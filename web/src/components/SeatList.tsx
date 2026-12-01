'use client';

import { useTranslations } from 'next-intl';
import { tierOf } from '@/hall';
import { useSeatNames } from '@/seat-names';
import { bestAvailable, SECTIONS, totalCents, type SeatView } from '@/seats';
import styles from './SeatList.module.css';

const PAIR = 2;

type Props = {
  seats: SeatView[];
  picked: SeatView[];
  busy: boolean;
  onTake: (seats: SeatView[]) => void;
  onClear: () => void;
};

// The screen-reader path to a hold: no map needed, every option is one button.
export function SeatList({ seats, picked, busy, onTake, onClear }: Props) {
  const t = useTranslations('pick');
  const names = useSeatNames();

  return (
    <section className={styles.list} aria-labelledby="pick-heading">
      <h2 id="pick-heading">{t('heading')}</h2>
      <ul className={styles.best}>
        {SECTIONS.map(({ id }) => {
          const run = bestAvailable(seats, id, PAIR);
          return (
            <li key={id}>
              {run ? (
                <button type="button" disabled={busy} onClick={() => onTake(run)}>
                  {t('best', {
                    count: PAIR,
                    section: id,
                    row: run[0].row,
                    price: names.money(run[0].priceCents),
                  })}
                </button>
              ) : (
                <span className={styles.none}>{t('bestNone', { section: id, count: PAIR })}</span>
              )}
            </li>
          );
        })}
      </ul>

      <h3>{t('picked')}</h3>
      {picked.length ? (
        <ul className={styles.picked}>
          {picked.map((s) => (
            <li key={s.id}>
              <span>
                <span className={styles.dot} data-tier={tierOf(s.priceCents)} aria-hidden="true" />
                {names.short(s)}
              </span>
              <span className={styles.price}>{names.money(s.priceCents)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.none}>{t('nothing')}</p>
      )}
      <div className={styles.actions}>
        <button
          type="button"
          className="primary"
          disabled={busy || !picked.length}
          onClick={() => onTake(picked)}
        >
          {busy
            ? t('holding')
            : t('hold', { count: picked.length, total: names.money(totalCents(picked)) })}
        </button>
        {picked.length > 0 && (
          <button type="button" onClick={onClear} disabled={busy}>
            {t('clear')}
          </button>
        )}
      </div>
    </section>
  );
}
