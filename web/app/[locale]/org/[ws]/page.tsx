'use client';

import { Select, Typography } from 'antd';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { AuditTable } from '@/components/org/AuditTable';
import { DoorPanel } from '@/components/org/DoorPanel';
import { OrdersTable } from '@/components/org/OrdersTable';
import { PayoutPanel } from '@/components/org/PayoutPanel';
import { ReconPanel } from '@/components/org/ReconPanel';
import { StatementTable } from '@/components/org/StatementTable';
import { SummaryTiles } from '@/components/org/SummaryTiles';
import { OrgShell } from '@/components/org/ViewAsBanner';
import styles from '@/components/org/org.module.css';
import { Link } from '@/i18n';
import { usePoll } from '@/ops-api';
import { type Me, type StatementShow, type Summary, useMe } from '@/org-api';

function Body({ me }: { me: Me }) {
  const t = useTranslations('org');
  const role = me.effectiveRole;
  const manages = role === 'owner' || role === 'manager';
  const statement = usePoll<{ shows: StatementShow[] }>('/org/statement', 10_000, true);
  const [chosen, setChosen] = useState<string>();
  const shows = statement.data?.shows ?? [];
  const show = shows.find((s) => s.showId === chosen) ?? shows[0];
  const summary = usePoll<Summary>(`/org/shows/${show?.showId}/summary`, 2000, !!show && role !== 'door');
  return (
    <>
      {statement.down && <Typography.Text type="danger">{t('down')}</Typography.Text>}
      {show && (
        <div className={styles.row}>
          <h2 className={styles.section}>{shows.length > 1 ? t('show') : show.title}</h2>
          {shows.length > 1 && (
            <Select
              aria-label={t('show')}
              value={show.showId}
              onChange={setChosen}
              options={shows.map((s) => ({ value: s.showId, label: s.title }))}
              style={{ minWidth: 220 }}
            />
          )}
          <Link href={`/shows/${show.showId}`}>
            {t('fanPage')}
          </Link>
        </div>
      )}
      {!show && !statement.down && <p>{t('noShows')}</p>}
      {show && summary.data && <SummaryTiles summary={summary.data} />}
      {show && summary.data && manages && <PayoutPanel payout={summary.data.payout} />}
      {show && role !== 'box_office' && <DoorPanel key={show.showId} showId={show.showId} canRevoke={manages} />}
      {show && role !== 'door' && <OrdersTable showId={show.showId} canRefund={manages} />}
      {manages && <StatementTable />}
      {manages && <ReconPanel owner={role === 'owner'} />}
      {manages && <AuditTable />}
    </>
  );
}

export default function DashboardPage() {
  const t = useTranslations('org');
  const { ws } = useParams<{ ws: string }>();
  const { me, state, reload } = useMe();
  const here = me?.workspaceId === ws;
  return (
    <OrgShell me={here ? me : null} reload={reload}>
      {state === 'loading' && <p>{t('loading')}</p>}
      {state === 'none' && <p role="alert">{t('signedOut')}</p>}
      {state === 'ok' && !here && <p role="alert">{t('otherWorkspace')}</p>}
      {me && here && <Body me={me} />}
    </OrgShell>
  );
}
