import { getTranslations, setRequestLocale } from 'next-intl/server';
import { LocaleSwitch } from '@/components/LocaleSwitch';
import { Link } from '@/i18n';
import '../../globals.css';
import styles from './layout.module.css';

// Fan pages only: the ops and hood pages are embedded in another site and carry their
// own page chrome, and antd on the ops side must not meet these global base styles.
type Props = { children: React.ReactNode; params: Promise<{ locale: string }> };

export default async function SiteLayout({ children, params }: Props) {
  // A layout renders apart from the locale layout above it, so it sets the locale itself.
  setRequestLocale((await params).locale);
  const t = await getTranslations('site');
  return (
    <>
      <header className={styles.header}>
        <Link href="/" className={styles.name}>
          {t('name')}
        </Link>
        <LocaleSwitch />
      </header>
      <main className={styles.main}>{children}</main>
      <footer className={styles.footer}>
        <Link href="/privacy">{t('privacy')}</Link> · {t('testMode')}
      </footer>
    </>
  );
}
