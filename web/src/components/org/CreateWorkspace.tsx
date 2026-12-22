'use client';

import { Button, Form, Input, Select, Typography } from 'antd';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createWorkspace, errorCode } from '@/org-api';
import styles from './org.module.css';

const TEMPLATES = ['club', 'theatre', 'arena'];
const STARTS = [15, 30, 60, 180, 720];
type Values = { template: string; title: string; minutes: number };

export function CreateWorkspace() {
  const t = useTranslations('org.create');
  const locale = useLocale();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(v: Values) {
    setBusy(true);
    setError(null);
    try {
      const startsAt = v.minutes === 30 ? undefined : new Date(Date.now() + v.minutes * 60_000).toISOString();
      const out = await createWorkspace({ template: v.template, title: v.title.trim(), startsAt });
      router.push(`/${locale}/org/${out.workspaceId}`);
    } catch (e) {
      const code = errorCode(e);
      setError(t(`error.${['bad_input', 'starts_at_range', 'workspace_limit'].includes(code) ? code : 'failed'}`));
      setBusy(false);
    }
  }

  return (
    <div className={styles.narrow}>
      <h2 className={styles.section}>{t('title')}</h2>
      <p className={styles.note}>{t('intro')}</p>
      <Form<Values>
        layout="vertical"
        onFinish={(v) => void submit(v)}
        initialValues={{ template: 'theatre', minutes: 30 }}
        requiredMark={false}
      >
        <Form.Item name="template" label={t('template')}>
          <Select options={TEMPLATES.map((k) => ({ value: k, label: t(`templates.${k}`) }))} />
        </Form.Item>
        <Form.Item
          name="title"
          label={t('showTitle')}
          rules={[{ required: true, whitespace: true, message: t('titleRequired') }]}
        >
          <Input maxLength={80} />
        </Form.Item>
        <Form.Item name="minutes" label={t('starts')}>
          <Select options={STARTS.map((m) => ({ value: m, label: t(`startsIn.${m}`) }))} />
        </Form.Item>
        {error && (
          <p role="alert">
            <Typography.Text type="danger">{error}</Typography.Text>
          </p>
        )}
        <Button type="primary" htmlType="submit" loading={busy}>
          {t('submit')}
        </Button>
      </Form>
    </div>
  );
}
