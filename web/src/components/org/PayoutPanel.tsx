'use client';

import { useFormatter, useTranslations } from 'next-intl';
import type { Payout } from '@/org-api';
import styles from './org.module.css';
import { Money } from './SummaryTiles';

export function PayoutPanel({ payout }: { payout: Payout }) {
  const t = useTranslations('org.payout');
  const format = useFormatter();
  const at = format.dateTime(new Date(payout.payoutAt), {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const account = ['active', 'stuck'].includes(payout.accountStatus)
    ? t(`account.${payout.accountStatus}`)
    : t('account.setup');
  const sent = payout.orders.sent > 0;
  return (
    <section aria-labelledby="payout-h">
      <h2 id="payout-h" className={styles.section}>
        {t('title')}
      </h2>
      <p role="status" className={styles.note}>
        {sent ? (
          <>
            {t('sent')} <Money cents={payout.sentCents} />
          </>
        ) : (
          t('waiting', { at, account })
        )}
      </p>
      <p className={styles.note}>
        {t('counts', {
          pending: payout.orders.pending,
          sent: payout.orders.sent,
          refunded: payout.orders.refunded,
        })}
      </p>
    </section>
  );
}
