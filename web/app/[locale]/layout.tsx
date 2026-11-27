import type { Metadata } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { LocaleSwitch } from '@/components/LocaleSwitch';
import { Link, routing } from '@/i18n';
import '../globals.css';
import styles from './layout.module.css';

type Props = { children: React.ReactNode; params: Promise<{ locale: string }> };

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'site' });
  return { title: t('name') };
}

export default async function LocaleLayout({ children, params }: Props) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('site');

  return (
    <html lang={locale}>
      <body>
        <NextIntlClientProvider>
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
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
