'use client';

import { useFormatter, useTranslations } from 'next-intl';
import type { DoorFlag } from '@/org-api';
import styles from './org.module.css';

export function DoorFlags({ flags }: { flags: DoorFlag[] }) {
  const t = useTranslations('org.doors');
  const format = useFormatter();

  const scan = (door: number, label: string, at: string) =>
    t('scan', {
      door,
      label,
      time: format.dateTime(new Date(at), {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }),
    });

  function line(f: DoorFlag) {
    const own = scan(f.door, f.deviceLabel, f.at);
    if (f.kind !== 'duplicate' || !f.otherAt) return t(`flag.${f.kind}`, { seat: f.seat, scan: own });
    const other = scan(f.otherDoor ?? f.door, f.otherDeviceLabel ?? '', f.otherAt);
    const [first, second] = f.otherAt < f.at ? [other, own] : [own, other];
    return t('flag.twice', { seat: f.seat, first, second });
  }

  return (
    <>
      <h3 className={styles.sub}>{t('flags')}</h3>
      {/* The text changes only with the number of flags, so polling stays silent. */}
      <p role="status" className={styles.note}>
        {flags.length ? t('flagCount', { n: flags.length }) : t('noFlags')}
      </p>
      {flags.length > 0 && (
        <ul className={styles.list}>
          {flags.map((f) => (
            <li key={f.id}>{line(f)}</li>
          ))}
        </ul>
      )}
    </>
  );
}
