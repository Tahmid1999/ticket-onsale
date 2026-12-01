'use client';

import { Button, Input, Popconfirm, Tag, Typography } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { adminLogin, adminMe, resetRace } from '@/ops-api';
import styles from './ops.module.css';

export function Admin() {
  const t = useTranslations('ops.admin');
  const [admin, setAdmin] = useState(false);
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    adminMe().then(setAdmin, () => setAdmin(false));
  }, []);

  async function login() {
    const code = await adminLogin(password).catch(() => 0);
    setPassword('');
    if (code === 201) {
      setAdmin(true);
      setStatus(null);
    } else {
      setStatus(code === 401 ? t('wrong') : code === 429 ? t('tooMany') : t('failed'));
    }
  }

  async function reset() {
    try {
      setStatus(t('done', { n: await resetRace() }));
    } catch {
      setStatus(t('resetFailed'));
    }
  }

  return (
    <div className={styles.row}>
      {admin ? (
        <>
          <Tag>{t('signedIn')}</Tag>
          <Popconfirm title={t('confirm')} okText={t('yes')} cancelText={t('no')} onConfirm={reset}>
            <Button danger>{t('reset')}</Button>
          </Popconfirm>
        </>
      ) : (
        <form
          className={styles.row}
          onSubmit={(e) => {
            e.preventDefault();
            void login();
          }}
        >
          <Input.Password
            aria-label={t('password')}
            placeholder={t('password')}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ width: 200 }}
          />
          <Button htmlType="submit">{t('login')}</Button>
        </form>
      )}
      {status && (
        <Typography.Text role="status" type={admin ? undefined : 'danger'}>
          {status}
        </Typography.Text>
      )}
    </div>
  );
}
