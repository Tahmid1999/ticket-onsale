'use client';

import { Button, Popconfirm, Typography } from 'antd';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { usePoll } from '@/ops-api';
import { type DoorDevice, type DoorPanelData, revokeDevice } from '@/org-api';
import { DoorCode } from './DoorCode';
import { DoorFlags } from './DoorFlags';
import styles from './org.module.css';
import { SampleTickets } from './SampleTickets';

const OFFLINE_MS = 30_000;

export function DoorPanel({ showId, canRevoke }: { showId: string; canRevoke: boolean }) {
  const t = useTranslations('org.doors');
  const panel = usePoll<DoorPanelData>(`/org/shows/${showId}/doors`, 3000, true);
  const [failed, setFailed] = useState(false);

  async function revoke(id: string) {
    try {
      await revokeDevice(showId, id);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }

  function state(d: DoorDevice) {
    const quiet = Date.now() - new Date(d.lastSeenAt).getTime();
    if (quiet <= OFFLINE_MS) return t('online');
    return t('offline', { min: Math.floor(quiet / 60_000), pending: d.pending });
  }

  return (
    <section aria-labelledby="doors-h">
      <h2 id="doors-h" className={styles.section}>
        {t('title')}
      </h2>
      {panel.down && (
        <Typography.Text role="status" type="danger">
          {t('down')}
        </Typography.Text>
      )}
      <DoorCode showId={showId} />
      {failed && (
        <p role="status" className={styles.note}>
          <Typography.Text type="danger">{t('revokeFailed')}</Typography.Text>
        </p>
      )}
      <ul className={styles.list}>
        {panel.data?.doors.map((door) => (
          <li key={door.door}>
            <strong>{t('door', { door: door.door })}</strong> <span>{t('in', { in: door.in, sold: door.sold })}</span>
            {door.devices.length === 0 ? (
              <p className={styles.device}>{t('noScanner')}</p>
            ) : (
              <ul className={styles.list}>
                {door.devices.map((d) => (
                  <li key={d.id} className={styles.device}>
                    <span>{d.label}</span>
                    <span>{state(d)}</span>
                    {canRevoke && (
                      <Popconfirm
                        title={t('confirm', { label: d.label })}
                        okText={t('revoke')}
                        cancelText={t('cancel')}
                        onConfirm={() => revoke(d.id)}
                      >
                        <Button size="small" aria-label={t('revokeOf', { label: d.label })}>
                          {t('revoke')}
                        </Button>
                      </Popconfirm>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {panel.data && <DoorFlags flags={panel.data.flags} />}
      <SampleTickets showId={showId} />
    </section>
  );
}
