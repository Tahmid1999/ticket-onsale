'use client';

import { useLocale, useTranslations } from 'next-intl';
import { euro, type Summary } from '@/org-api';
import styles from './org.module.css';

export function Money({ cents }: { cents: number }) {
  return <span className={styles.mono}>{euro(useLocale(), cents)}</span>;
}

export function SummaryTiles({ summary }: { summary: Summary }) {
  const t = useTranslations('org.tiles');
  const money: [string, number][] = [
    ['gross', summary.grossCents],
    ['vat', summary.vatCents],
    ['platformFee', summary.platformFeeCents],
    ['refunded', summary.refundedCents],
    ['net', summary.netToOrganizerCents],
  ];
  return (
    <>
      <dl className={styles.tiles} aria-label={t('label')}>
        <div className={styles.tile}>
          <dt>{t('sold')}</dt>
          <dd className={styles.mono}>{summary.sold}</dd>
        </div>
        <div className={styles.tile}>
          <dt>{t('seatsLeft')}</dt>
          <dd className={styles.mono}>{summary.seatsLeft}</dd>
        </div>
        {money.map(([key, cents]) => (
          <div className={styles.tile} key={key}>
            <dt>{t(key)}</dt>
            <dd>
              <Money cents={cents} />
            </dd>
          </div>
        ))}
      </dl>
      {summary.sim.orders > 0 && (
        <p className={styles.note}>
          {t('sim', { n: summary.sim.orders, sold: summary.sim.sold })} <Money cents={summary.sim.grossCents} />
        </p>
      )}
    </>
  );
}
