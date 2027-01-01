'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ApiError, deleteMe, exportMe } from '@/api';
import { dropSocket } from '@/live';
import { forgetGuest } from '@/my-data';
import styles from './MyData.module.css';
import { Sheet } from './Sheet';

type Result = 'saved' | 'deleted' | 'nothing' | 'paying' | 'failed';

const resultOf = (e: unknown): Result => {
  if (!(e instanceof ApiError)) return 'failed';
  if (e.status === 401) return 'nothing';
  return e.body.error === 'paying' ? 'paying' : 'failed';
};

export function MyData() {
  const t = useTranslations('privacy.myData');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (asking) cancel.current?.focus();
  }, [asking]);

  // aria-disabled, not disabled: a disabled button drops the keyboard focus it has.
  async function run(action: () => Promise<Result>) {
    if (busy) return;
    setBusy(true);
    setResult(null);
    try {
      setResult(await action());
    } catch (e) {
      setResult(resultOf(e));
    }
    setBusy(false);
  }

  async function download(): Promise<Result> {
    const data = await exportMe();
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'my-ticket-data.json';
    link.click();
    // Safari opens the file only after the click is over, so the address has to live on for a bit.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return 'saved';
  }

  async function erase(): Promise<Result> {
    await deleteMe();
    forgetGuest();
    dropSocket();
    return 'deleted';
  }

  function close() {
    setAsking(false);
    opener.current?.focus();
  }

  const bad = result === 'paying' || result === 'failed';

  return (
    <section className={styles.data} aria-labelledby="my-data-h">
      <h2 id="my-data-h">{t('title')}</h2>
      <div className={styles.actions}>
        <button type="button" aria-disabled={busy} onClick={() => void run(download)}>
          {t('download')}
        </button>
        <button type="button" ref={opener} aria-disabled={busy} onClick={() => !busy && setAsking(true)}>
          {t('delete')}
        </button>
      </div>
      <p role="status">{result && !bad && t(result)}</p>
      {bad && <p role="alert">{t(result)}</p>}
      {asking && (
        <Sheet phone open summary={t('ask')} onOpenChange={(open) => !open && close()}>
          <p>{t('warning')}</p>
          <div className={styles.actions}>
            <button type="button" ref={cancel} onClick={close}>
              {t('keep')}
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                close();
                void run(erase);
              }}
            >
              {t('yes')}
            </button>
          </div>
        </Sheet>
      )}
    </section>
  );
}
