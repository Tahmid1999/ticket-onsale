'use client';

import { Button, Typography } from 'antd';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { errorCode, joinWorkspace } from '@/org-api';
import styles from './org.module.css';

export function JoinWorkspace({ token }: { token?: string }) {
  const t = useTranslations('org.join');
  const locale = useLocale();
  const router = useRouter();
  const [error, setError] = useState<string | null>(token ? null : t('noToken'));
  const [busy, setBusy] = useState(false);

  async function join() {
    setBusy(true);
    try {
      const out = await joinWorkspace(token ?? '');
      router.push(`/${locale}/org/${out.workspaceId}`);
    } catch (e) {
      setError(errorCode(e) === 'invite_gone' ? t('gone') : t('failed'));
      setBusy(false);
    }
  }

  return (
    <div className={styles.narrow}>
      <h2 className={styles.section}>{t('title')}</h2>
      <p className={styles.note}>{t('intro')}</p>
      {error && (
        <p role="alert">
          <Typography.Text type="danger">{error}</Typography.Text>
        </p>
      )}
      <Button type="primary" disabled={!token} loading={busy} onClick={() => void join()}>
        {t('submit')}
      </Button>
    </div>
  );
}
