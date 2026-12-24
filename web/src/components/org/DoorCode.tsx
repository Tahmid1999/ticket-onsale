'use client';

import { Button, Typography } from 'antd';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { createDoorCode } from '@/org-api';
import styles from './org.module.css';

export function DoorCode({ showId }: { showId: string }) {
  const t = useTranslations('org.doors');
  const format = useFormatter();
  const [code, setCode] = useState<{ code: string; expiresAt: string }>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function get() {
    setBusy(true);
    try {
      setCode(await createDoorCode(showId));
      setFailed(false);
    } catch {
      setFailed(true);
    }
    setBusy(false);
  }

  return (
    <>
      <Button loading={busy} onClick={() => void get()}>
        {t('getCode')}
      </Button>
      <div role="status">
        {failed && (
          <p className={styles.note}>
            <Typography.Text type="danger">{t('codeFailed')}</Typography.Text>
          </p>
        )}
        {code && (
          <>
            <p className={styles.code}>{code.code}</p>
            <p className={styles.note}>
              {t('codeHelp', {
                at: format.dateTime(new Date(code.expiresAt), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  hourCycle: 'h23',
                }),
              })}
            </p>
          </>
        )}
      </div>
    </>
  );
}
