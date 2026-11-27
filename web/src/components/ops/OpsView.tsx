'use client';

import { ConfigProvider, Select, Tabs, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import {
  type OpsHold,
  type OpsLedger,
  type OpsRace,
  type OpsSales,
  type OpsShow,
  type OpsWebhooks,
  usePoll,
} from '@/ops-api';
import { Admin } from './Admin';
import { Mono } from './Mono';
import { OpsTable } from './OpsTable';
import styles from './ops.module.css';

// antd's stock blue is 4.1:1 on white, under the 4.5:1 the page is held to; this is the
// next step darker in its own blue scale. The one token that is not the default.
const PRIMARY = '#0958d9';

type Panel = { active: boolean };

function useTime() {
  const format = useFormatter();
  return (iso: string | null) =>
    iso ? format.dateTime(new Date(iso), { dateStyle: 'short', timeStyle: 'medium' }) : '–';
}

function Down({ down }: { down: boolean }) {
  const t = useTranslations('ops');
  return down ? (
    <Typography.Text role="status" type="danger">
      {t('failed')}
    </Typography.Text>
  ) : null;
}

const num = (n: number) => <Mono>{n}</Mono>;
const mono = (v: string) => <Mono>{v}</Mono>;
const monoOrDash = (v: string | null) => (v ? <Mono>{v}</Mono> : '–');

function ShowsPanel({ active }: Panel) {
  const t = useTranslations('ops');
  const time = useTime();
  const { data, down } = usePoll<OpsShow[]>('/ops/shows', 5000, active);
  const columns: ColumnsType<OpsShow> = [
    { title: t('col.title'), dataIndex: 'title' },
    { title: t('col.workspace'), dataIndex: 'workspace', render: mono },
    { title: t('col.mode'), dataIndex: 'mode' },
    { title: t('col.kind'), dataIndex: 'kind' },
    { title: t('col.starts'), dataIndex: 'startsAt', render: time },
    { title: t('col.free'), align: 'right', render: (_, r) => num(r.seats.free) },
    { title: t('col.held'), align: 'right', render: (_, r) => num(r.seats.held) },
    { title: t('col.paying'), align: 'right', render: (_, r) => num(r.seats.paying) },
    { title: t('col.sold'), align: 'right', render: (_, r) => num(r.seats.sold) },
    { title: t('col.show'), dataIndex: 'id', render: mono },
  ];
  return (
    <>
      <Down down={down} />
      <OpsTable
        label={t('tabs.shows')}
        rowKey="id"
        columns={columns}
        dataSource={data ?? []}
        loading={!data && !down}
      />
    </>
  );
}

function SalesPanel({ active, initialShow }: Panel & { initialShow?: string }) {
  const t = useTranslations('ops');
  const time = useTime();
  const shows = usePoll<OpsShow[]>('/ops/shows', 30_000, active);
  const [chosen, setChosen] = useState(initialShow);
  const options = (shows.data ?? []).filter((s) => s.kind === 'onsale');
  const show = chosen ?? options[0]?.id;
  const sales = usePoll<OpsSales>(`/ops/shows/${show}/sales`, 5000, active && !!show);

  const totals: ColumnsType<OpsSales> = [
    { title: t('sales.gross'), align: 'right', render: (_, r) => num(r.grossCents) },
    { title: t('sales.vat'), align: 'right', render: (_, r) => num(r.vatCents) },
    { title: t('sales.platformFee'), align: 'right', render: (_, r) => num(r.platformFeeCents) },
    { title: t('sales.stripeFee'), align: 'right', render: (_, r) => num(r.stripeFeeCents) },
    { title: t('col.free'), align: 'right', render: (_, r) => num(r.free) },
    { title: t('col.held'), align: 'right', render: (_, r) => num(r.held) },
    { title: t('col.paying'), align: 'right', render: (_, r) => num(r.paying) },
    { title: t('col.sold'), align: 'right', render: (_, r) => num(r.sold) },
  ];
  const orders: ColumnsType<OpsSales['orders'][number]> = [
    { title: t('col.time'), dataIndex: 'createdAt', render: time },
    { title: t('col.order'), dataIndex: 'id', render: mono },
    { title: t('col.fan'), dataIndex: 'fan' },
    { title: t('col.seats'), dataIndex: 'seats', render: (v: string[]) => <Mono>{v.join(' ')}</Mono> },
    { title: t('col.total'), align: 'right', render: (_, r) => num(r.totalCents) },
    { title: t('col.fee'), align: 'right', render: (_, r) => num(r.platformFeeCents) },
    {
      title: t('col.payment'),
      render: (_, r) => (
        <>
          {r.payment} {r.isSimulated && <Tag>{t('sim')}</Tag>}
        </>
      ),
    },
  ];
  return (
    <>
      <div className={styles.row}>
        <Select
          aria-label={t('sales.pick')}
          value={show}
          onChange={setChosen}
          options={options.map((s) => ({ value: s.id, label: s.title }))}
          style={{ minWidth: 220 }}
        />
        <Down down={shows.down || sales.down} />
      </div>
      {sales.data && (
        <>
          <OpsTable label={t('sales.summary')} rowKey={() => 'totals'} columns={totals} dataSource={[sales.data]} />
          <h2 className={styles.section}>{t('sales.orders')}</h2>
          <OpsTable label={t('sales.orders')} rowKey="id" columns={orders} dataSource={sales.data.orders} />
        </>
      )}
    </>
  );
}

function HoldsPanel({ active }: Panel) {
  const t = useTranslations('ops');
  const time = useTime();
  const { data, down } = usePoll<OpsHold[]>('/ops/holds', 2000, active);
  const columns: ColumnsType<OpsHold> = [
    { title: t('col.hold'), dataIndex: 'id', render: mono },
    { title: t('col.show'), dataIndex: 'show', render: mono },
    { title: t('col.fan'), dataIndex: 'fan' },
    { title: t('col.seats'), dataIndex: 'seats', render: (v: string[]) => <Mono>{v.join(' ')}</Mono> },
    { title: t('col.provider'), dataIndex: 'provider' },
    { title: t('col.status'), dataIndex: 'status' },
    { title: t('col.until'), render: (_, r) => time(r.payingUntil ?? r.heldUntil) },
  ];
  return (
    <>
      <Down down={down} />
      <OpsTable
        label={t('tabs.holds')}
        rowKey="id"
        columns={columns}
        dataSource={data ?? []}
        loading={!data && !down}
      />
    </>
  );
}

function WebhooksPanel({ active }: Panel) {
  const t = useTranslations('ops');
  const time = useTime();
  const { data, down } = usePoll<OpsWebhooks>('/ops/webhooks', 5000, active);
  const columns: ColumnsType<OpsWebhooks['events'][number]> = [
    { title: t('col.received'), dataIndex: 'receivedAt', render: time },
    { title: t('col.event'), dataIndex: 'id', render: mono },
    { title: t('col.source'), dataIndex: 'source' },
    { title: t('col.type'), dataIndex: 'type', render: mono },
    {
      title: t('col.processed'),
      dataIndex: 'processedAt',
      render: (v: string | null) => (v ? time(v) : t('pending')),
    },
    { title: t('col.result'), dataIndex: 'result', render: monoOrDash },
  ];
  return (
    <>
      <div className={styles.row}>
        {data && <Typography.Text>{t('webhooks.duplicates', { n: data.duplicates })}</Typography.Text>}
        <Down down={down} />
      </div>
      <OpsTable
        label={t('webhooks.caption')}
        rowKey="id"
        columns={columns}
        dataSource={data?.events ?? []}
        loading={!data && !down}
      />
    </>
  );
}

function LedgerPanel({ active }: Panel) {
  const t = useTranslations('ops');
  const time = useTime();
  const { data, down } = usePoll<OpsLedger>('/ops/ledger', 5000, active);
  const balances = Object.entries(data?.balances ?? {}).map(([account, balance]) => ({ account, balance }));
  const lines = (data?.transactions ?? []).flatMap((x) =>
    x.lines.map((l) => ({ ...l, txnId: x.txnId, createdAt: x.createdAt, key: `${x.txnId}-${l.account}` })),
  );
  const balanceCols: ColumnsType<(typeof balances)[number]> = [
    { title: t('col.account'), dataIndex: 'account', render: mono },
    { title: t('col.balance'), dataIndex: 'balance', align: 'right', render: num },
  ];
  const lineCols: ColumnsType<(typeof lines)[number]> = [
    { title: t('col.time'), dataIndex: 'createdAt', render: time },
    { title: t('col.txn'), dataIndex: 'txnId', render: mono },
    { title: t('col.account'), dataIndex: 'account', render: mono },
    { title: t('col.workspace'), dataIndex: 'workspace', render: monoOrDash },
    { title: t('col.amount'), dataIndex: 'amountCents', align: 'right', render: num },
    { title: t('col.sim'), dataIndex: 'sim', render: (v: boolean) => (v ? <Tag>{t('sim')}</Tag> : null) },
  ];
  return (
    <>
      <Down down={down} />
      <h2 className={styles.section}>{t('ledger.balances')}</h2>
      <OpsTable label={t('ledger.balances')} rowKey="account" columns={balanceCols} dataSource={balances} />
      <h2 className={styles.section}>{t('ledger.transactions')}</h2>
      <OpsTable
        label={t('ledger.transactions')}
        rowKey="key"
        columns={lineCols}
        dataSource={lines}
        loading={!data && !down}
      />
    </>
  );
}

function RacesPanel({ active }: Panel) {
  const t = useTranslations('ops');
  const time = useTime();
  const { data, down } = usePoll<OpsRace[]>('/ops/races', 10_000, active);
  const side = (title: string, key: 'naive' | 'real'): ColumnsType<OpsRace>[number] => ({
    title,
    children: [
      { title: t('col.sold'), align: 'right', render: (_, r) => num(r[key].sold) },
      { title: t('col.oversold'), align: 'right', render: (_, r) => num(r[key].oversold) },
      { title: t('col.charged'), align: 'right', render: (_, r) => num(r[key].chargedForLostSeat) },
    ],
  });
  const columns: ColumnsType<OpsRace> = [
    { title: t('col.started'), dataIndex: 'startedAt', render: time },
    side(t('col.naive'), 'naive'),
    side(t('col.real'), 'real'),
  ];
  return (
    <>
      <Down down={down} />
      <OpsTable
        label={t('tabs.races')}
        rowKey="startedAt"
        columns={columns}
        dataSource={data ?? []}
        loading={!data && !down}
        bordered
      />
    </>
  );
}

export function OpsView({ initialShow }: { initialShow?: string }) {
  const t = useTranslations('ops');
  const [tab, setTab] = useState(initialShow ? 'sales' : 'shows');
  const item = (key: string, panel: (active: boolean) => React.ReactNode) => ({
    key,
    label: t(`tabs.${key}`),
    children: panel(tab === key),
  });
  return (
    <ConfigProvider theme={{ token: { colorPrimary: PRIMARY } }}>
      <div className={styles.page}>
        <div className={styles.bar}>
          <h1 className={styles.title}>{t('title')}</h1>
          <Admin />
        </div>
        <p className={styles.note}>{t('readOnly')}</p>
        <Tabs
          size="small"
          activeKey={tab}
          onChange={setTab}
          items={[
            item('shows', (a) => <ShowsPanel active={a} />),
            item('sales', (a) => <SalesPanel active={a} initialShow={initialShow} />),
            item('holds', (a) => <HoldsPanel active={a} />),
            item('webhooks', (a) => <WebhooksPanel active={a} />),
            item('ledger', (a) => <LedgerPanel active={a} />),
            item('races', (a) => <RacesPanel active={a} />),
          ]}
        />
      </div>
    </ConfigProvider>
  );
}
