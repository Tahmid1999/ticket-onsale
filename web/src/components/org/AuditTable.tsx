'use client';

import { Button, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useFormatter, useTranslations } from 'next-intl';
import { OpsTable } from '@/components/ops/OpsTable';
import { type AuditRow, useCursorList } from '@/org-api';
import styles from './org.module.css';

const mono = (v: string) => <span className={styles.mono}>{v}</span>;
const change = (r: AuditRow) =>
  r.before == null && r.after == null ? '–' : mono(JSON.stringify({ before: r.before, after: r.after }));

export function AuditTable() {
  const t = useTranslations('org.audit');
  const format = useFormatter();
  const list = useCursorList<AuditRow, 'entries'>('/org/audit', 'entries', 5000);
  const columns: ColumnsType<AuditRow> = [
    {
      title: t('col.time'),
      dataIndex: 'at',
      render: (v: string) => format.dateTime(new Date(v), { dateStyle: 'short', timeStyle: 'medium' }),
    },
    { title: t('col.action'), dataIndex: 'action', render: mono },
    { title: t('col.role'), dataIndex: 'role' },
    { title: t('col.actor'), dataIndex: 'actor', render: mono },
    { title: t('col.entity'), render: (_, r) => mono(`${r.entity} ${r.entityId}`) },
    { title: t('col.change'), render: (_, r) => change(r) },
  ];
  return (
    <section aria-labelledby="audit-h">
      <h2 id="audit-h" className={styles.section}>
        {t('title')}
      </h2>
      {list.down && (
        <Typography.Text role="status" type="danger">
          {t('down')}
        </Typography.Text>
      )}
      <OpsTable<AuditRow>
        label={t('title')}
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
