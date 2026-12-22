'use client';

import { Button, Popconfirm, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { OpsTable } from '@/components/ops/OpsTable';
import { errorCode, type OrderRow, refundOrder, useCursorList } from '@/org-api';
import styles from './org.module.css';
import { Money } from './SummaryTiles';

const REFUND_ERRORS = ['already_refunded', 'refunds_closed_payout_sent', 'not_captured', 'refund_limit'];

export function OrdersTable({ showId, canRefund }: { showId: string; canRefund: boolean }) {
  const t = useTranslations('org.orders');
  const format = useFormatter();
  const list = useCursorList<OrderRow, 'orders'>(`/org/shows/${showId}/orders`, 'orders', 2000);
  const [notice, setNotice] = useState<{ bad: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function refund(id: string) {
    setBusy(id);
    try {
      const out = await refundOrder(id);
      setNotice({ bad: false, text: t(out.refundState === 'done' ? 'refunded' : 'sending') });
    } catch (e) {
      const code = errorCode(e);
      setNotice({ bad: true, text: t(`error.${REFUND_ERRORS.includes(code) ? code : 'failed'}`) });
    }
    setBusy(null);
  }

  function action(r: OrderRow) {
    if (!canRefund) return null;
    if (r.badges.includes('paid out')) return t('error.refunds_closed_payout_sent');
    if (r.badges.includes('refunded')) return null;
    return (
      <Popconfirm
        title={t('confirm')}
        okText={t('refund')}
        cancelText={t('cancel')}
        onConfirm={() => refund(r.id)}
      >
        <Button size="small" loading={busy === r.id}>
          {t('refund')}
        </Button>
      </Popconfirm>
    );
  }

  const columns: ColumnsType<OrderRow> = [
    {
      title: t('col.time'),
      dataIndex: 'createdAt',
      render: (v: string) => format.dateTime(new Date(v), { dateStyle: 'short', timeStyle: 'medium' }),
    },
    { title: t('col.order'), dataIndex: 'id', render: (v: string) => <span className={styles.mono}>{v}</span> },
    {
      title: t('col.seats'),
      dataIndex: 'seats',
      render: (v: string[]) => <span className={styles.mono}>{v.join(' ')}</span>,
    },
    { title: t('col.total'), align: 'right', render: (_, r) => <Money cents={r.totalCents} /> },
    {
      title: t('col.status'),
      dataIndex: 'badges',
      render: (v: string[]) => v.map((b) => <Tag key={b}>{t(`badge.${b === 'paid out' ? 'paidOut' : b}`)}</Tag>),
    },
    { title: t('col.action'), render: (_, r) => action(r) },
  ];
  return (
    <section aria-labelledby="orders-h">
      <h2 id="orders-h" className={styles.section}>
        {t('title')}
      </h2>
      {list.down && (
        <Typography.Text role="status" type="danger">
          {t('down')}
        </Typography.Text>
      )}
      {notice && (
        <p role="status" className={styles.note}>
          <Typography.Text type={notice.bad ? 'danger' : undefined}>{notice.text}</Typography.Text>
        </p>
      )}
      <OpsTable<OrderRow>
        label={t('title')}
        size="small"
        rowKey="id"
        columns={columns}
        dataSource={list.rows}
        loading={list.loading}
        pagination={false}
        locale={{ emptyText: t('empty') }}
      />
      {list.hasMore && (
        <Button className={styles.note} onClick={() => void list.more()}>
          {t('more')}
        </Button>
      )}
    </section>
  );
}
