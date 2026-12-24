'use client';

import { Button, Typography } from 'antd';
import { useTranslations } from 'next-intl';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { type SampleTicket, sampleTickets } from '@/org-api';
import styles from './org.module.css';

type Samples = Awaited<ReturnType<typeof sampleTickets>>;

export function SampleTickets({ showId }: { showId: string }) {
  const t = useTranslations('org.doors.samples');
  const [open, setOpen] = useState(false);
  const [samples, setSamples] = useState<Samples>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    sampleTickets(showId).then(
      (s) => {
        if (!live) return;
        setSamples(s);
        setFailed(false);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [open, showId]);

  return (
    <details className={styles.samples} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{t('title')}</summary>
      {failed && (
        <p role="status" className={styles.note}>
          <Typography.Text type="danger">{t('failed')}</Typography.Text>
        </p>
      )}
      {samples && samples.tickets.length === 0 && <p className={styles.note}>{t('none')}</p>}
      {samples && samples.tickets.length > 0 && (
        <>
          <p className={styles.note}>{t('help', { door: samples.door })}</p>
          <ul className={styles.cards}>
            {samples.tickets.map((ticket) => (
              <Sample key={ticket.kind} ticket={ticket} />
            ))}
          </ul>
        </>
      )}
    </details>
  );
}

function Sample({ ticket }: { ticket: SampleTicket }) {
  const t = useTranslations('org.doors.samples');
  const [src, setSrc] = useState<string>();
  const [copied, setCopied] = useState<boolean>();
  const name = t(`kind.${ticket.kind}`);

  useEffect(() => {
    let live = true;
    void QRCode.toDataURL(ticket.text, { errorCorrectionLevel: 'M', margin: 2, width: 240 }).then(
      (url) => live && setSrc(url),
    );
    return () => {
      live = false;
    };
  }, [ticket.text]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(ticket.text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <li className={styles.tile}>
      <h3 className={styles.sub}>{name}</h3>
      <p className={styles.note}>{t('seat', { seat: ticket.seat, door: ticket.door })}</p>
      {/* A data URL from the qrcode package; next/image has nothing to optimise here. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} width={180} height={180} alt={t('qr', { name })} />}
      <p className={styles.note}>{t(`expect.${ticket.kind}`, { door: ticket.door })}</p>
      <Button size="small" aria-label={t('copyOf', { name })} onClick={() => void copy()}>
        {t('copy')}
      </Button>
      <p role="status" className={styles.note}>
        {copied !== undefined && t(copied ? 'copied' : 'copyFailed')}
      </p>
    </li>
  );
}
