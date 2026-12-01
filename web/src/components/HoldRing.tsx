import styles from './HoldRing.module.css';

type Props = {
  left: number;
  total: number;
  warnBelowMs?: number;
  children: React.ReactNode;
};

const R = 52;
const C = 2 * Math.PI * R;

// The hold drawn as what is left of it. When a slow bank stretches the pay window, the end
// moves later and the ring fills back up: that is what happened.
export function HoldRing({ left, total, warnBelowMs = 60_000, children }: Props) {
  const fraction = total > 0 ? Math.min(1, Math.max(0, left / total)) : 0;
  return (
    <div
      className={`${styles.ring} ${left <= warnBelowMs ? styles.warn : ''}`}
      data-testid="hold-ring"
      data-fraction={fraction.toFixed(3)}
    >
      <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">
        <circle cx="60" cy="60" r={R} className={styles.track} />
        <circle
          cx="60"
          cy="60"
          r={R}
          className={styles.left}
          strokeDasharray={C}
          strokeDashoffset={C * (1 - fraction)}
        />
      </svg>
      <div className={styles.inside}>{children}</div>
    </div>
  );
}
