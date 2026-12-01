import { useTranslations } from 'next-intl';
import styles from './Steps.module.css';

export type Step = 'seats' | 'pay' | 'ticket';
const ORDER: Step[] = ['seats', 'pay', 'ticket'];

export function Steps({ at }: { at: Step }) {
  const t = useTranslations('steps');
  const now = ORDER.indexOf(at);
  return (
    <ol className={styles.steps} aria-label={t('label')}>
      {ORDER.map((step, i) => (
        <li
          key={step}
          aria-current={i === now ? 'step' : undefined}
          className={i < now ? styles.done : i === now ? styles.now : undefined}
        >
          {i < now && (
            <>
              <span className={styles.check} aria-hidden="true" />
              <span className={styles.hidden}>{t('done')} </span>
            </>
          )}
          {t(step)}
        </li>
      ))}
    </ol>
  );
}
