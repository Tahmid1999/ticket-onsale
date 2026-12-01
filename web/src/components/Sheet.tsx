'use client';

import { useEffect, useId, useRef, type PointerEvent, type ReactNode } from 'react';
import styles from './Sheet.module.css';

type Props = {
  // On a phone the panel becomes a sheet at the bottom of the screen; elsewhere the
  // children render where they are.
  phone: boolean;
  summary: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
};

const DRAG = 40;

export function Sheet({ phone, summary, open, onOpenChange, children }: Props) {
  const bodyId = useId();
  const body = useRef<HTMLDivElement>(null);
  const startY = useRef<number | null>(null);

  useEffect(() => {
    if (!phone || !open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onOpenChange(false);
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [phone, open, onOpenChange]);

  if (!phone) return <>{children}</>;

  const down = (e: PointerEvent) => (startY.current = e.clientY);
  const up = (e: PointerEvent) => {
    if (startY.current === null) return;
    const dy = e.clientY - startY.current;
    startY.current = null;
    if (dy < -DRAG) onOpenChange(true);
    if (dy > DRAG) onOpenChange(false);
  };

  return (
    <div className={`${styles.sheet} ${open ? styles.open : ''}`} data-testid="sheet">
      <button
        type="button"
        className={styles.summary}
        aria-expanded={open}
        aria-controls={bodyId}
        onPointerDown={down}
        onPointerUp={up}
        onClick={() => {
          onOpenChange(!open);
          // Into the sheet, so a keyboard or screen-reader user lands where it opened.
          if (!open) requestAnimationFrame(() => body.current?.focus());
        }}
      >
        <span className={styles.grip} aria-hidden="true" />
        {summary}
      </button>
      <div id={bodyId} ref={body} tabIndex={-1} className={styles.body} hidden={!open}>
        {children}
      </div>
    </div>
  );
}
