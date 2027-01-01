'use client';

import { Button } from 'antd';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { errorCode, sendBots } from '@/org-api';
import styles from './org.module.css';

export function SendBots({ showId }: { showId: string }) {
  const t = useTranslations('org.bots');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function send() {
    setSending(true);
    try {
      const { count } = await sendBots(showId);
      setNotice(t('sent', { count }));
    } catch (e) {
      setNotice(errorCode(e) === 'bots_cooldown' ? t('cooldown') : t('failed'));
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <Button disabled={sending} onClick={() => void send()}>
        {t('send')}
      </Button>
      {notice && (
        <p role="status" className={styles.note}>
          {notice}
        </p>
      )}
    </>
  );
}
