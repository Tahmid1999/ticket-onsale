'use client';

import { Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useTranslations } from 'next-intl';
import { OpsTable } from '@/components/ops/OpsTable';
import { usePoll } from '@/ops-api';
import type { StatementShow } from '@/org-api';
import styles from './org.module.css';
import { Money } from './SummaryTiles';

const COLUMNS = {
  gross: (s: StatementShow) => s.grossCents,
  vat: (s: StatementShow) => s.vatCents,
  noVat: (s: StatementShow) => s.grossCents - s.vatCents,
  fee: (s: StatementShow) => s.platformFeeCents,
  net: (s: StatementShow) => s.netCents,
  paidOut: (s: StatementShow) => s.paidOutCents,
};

export function StatementTable() {
  const t = useTranslations('org.statement');
  const { data, down } = usePoll<{ shows: StatementShow[] }>('/org/statement', 10_000, true);
  const shows = data?.shows ?? [];

  const columns: ColumnsType<StatementShow> = [
    { title: t('col.show'), dataIndex: 'title' },
    ...Object.entries(COLUMNS).map(([key, cents]) => ({
      key,
      title: t(`col.${key}`),
      align: 'right' as const,
      render: (_: unknown, s: StatementShow) => <Money cents={cents(s)} />,
    })),
  ];

  const totals = () => (
    <Table.Summary.Row>
      <Table.Summary.Cell index={0}>{t('total')}</Table.Summary.Cell>
      {Object.entries(COLUMNS).map(([key, cents], i) => (
        <Table.Summary.Cell key={key} index={i + 1} align="right">
          <Money cents={shows.reduce((sum, s) => sum + cents(s), 0)} />
        </Table.Summary.Cell>
      ))}
    </Table.Summary.Row>
  );

  return (
    <section aria-labelledby="statement-h">
      <h2 id="statement-h" className={styles.section}>
        {t('title')}
      </h2>
      {down && (
        <Typography.Text role="status" type="danger">
          {t('down')}
        </Typography.Text>
      )}
      <OpsTable<StatementShow>
        label={t('title')}
        rowKey="showId"
        columns={columns}
        dataSource={shows}
        loading={!data && !down}
        summary={shows.length ? totals : undefined}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: t('empty') }}
      />
    </section>
  );
}
