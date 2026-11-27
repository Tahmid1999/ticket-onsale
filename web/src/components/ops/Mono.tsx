import styles from './ops.module.css';

export function Mono({ children }: { children: React.ReactNode }) {
  return <span className={styles.mono}>{children}</span>;
}
