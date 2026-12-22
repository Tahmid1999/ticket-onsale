'use client';

import { Button, Typography } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { OpsTable } from '@/components/ops/OpsTable';
import { adminMe, usePoll } from '@/ops-api';
import { errorCode, loseNextWebhook, type ReconRun, runRecon } from '@/org-api';
import styles from './org.module.css';

export function ReconPanel({ owner }: { owner: boolean }) {
  const t = useTranslations('org.recon');
  const [admin, setAdmin] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { data, down } = usePoll<{ run: ReconRun | null }>('/org/recon/latest', 3000, true);
  const run = data?.run;

  useEffect(() => {
    adminMe().then(setAdmin, () => setAdmin(false));
  }, []);

  async function lose() {
    try {
      await loseNextWebhook();
      setNotice(t('armed'));
    } catch {
      setNotice(t('failed'));
    }
  }

  async function runNow() {
    setNotice(t('running'));
    try {
      await runRecon();
      setNotice(t('ran'));
    } catch (e) {
      setNotice(errorCode(e) === 'recon_since_unset' ? t('sinceUnset') : t('failed'));
    }
  }

  return (
    <section aria-labelledby="recon-h">
      <h2 id="recon-h" className={styles.section}>
        {t('title')}
      </h2>
      <div className={styles.row}>
        {admin && <Button onClick={() => void runNow()}>{t('run')}</Button>}
        {owner && <Button onClick={() => void lose()}>{t('lose')}</Button>}
        {down && (
          <Typography.Text role="status" type="danger">
            {t('down')}
          </Typography.Text>
        )}
      </div>
      {notice && (
        <p role="status" className={styles.note}>
          {notice}
        </p>
      )}
      <p className={styles.note}>
        {run
          ? t('last', {
              state: run.ok ? t('clean') : t('differences'),
              matched: run.matched,
              missing: run.missingInLedger + run.missingInStripe,
              mismatched: run.mismatched,
              healed: run.healed,
            })
          : t('never')}
      </p>
      {run && run.items.length > 0 && (
        <OpsTable
          label={t('items')}
          rowKey="ref"
          dataSource={run.items}
          columns={[
            { title: t('col.kind'), dataIndex: 'kind' },
            { title: t('col.ref'), dataIndex: 'ref', render: (v: string) => <span className={styles.mono}>{v}</span> },
            { title: t('col.stripe'), dataIndex: 'stripeCents', align: 'right', render: cents },
            { title: t('col.ledger'), dataIndex: 'ledgerCents', align: 'right', render: cents },
          ]}
        />
      )}
    </section>
  );
}

const cents = (v: number | null) => (v === null ? '–' : <span className={styles.mono}>{v}</span>);
