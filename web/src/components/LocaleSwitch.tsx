'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link, routing, usePathname } from '@/i18n';
import styles from './LocaleSwitch.module.css';

const NAMES: Record<string, string> = { en: 'English', de: 'Deutsch' };

export function LocaleSwitch() {
  const locale = useLocale();
  const pathname = usePathname();
  const t = useTranslations('site');

  return (
    <nav aria-label={t('language')}>
      <ul className={styles.list}>
        {routing.locales.map((l) => (
          <li key={l}>
            <Link
              href={pathname}
              locale={l}
              lang={l}
              hrefLang={l}
              aria-current={l === locale ? 'true' : undefined}
            >
              {NAMES[l]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
