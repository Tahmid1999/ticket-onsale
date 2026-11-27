import { getTranslations, setRequestLocale } from 'next-intl/server';
import { RaceBoard } from '@/components/RaceBoard';
import { Link } from '@/i18n';
import styles from './page.module.css';

export default async function Race({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('race');
  const show = process.env.NEXT_PUBLIC_DEMO_SHOW_ID;

  return (
    <>
      <h1 className={styles.title}>{t('title')}</h1>
      <p className={styles.intro}>{t('intro')}</p>
      <p className={styles.compressed}>{t('compressed')}</p>
      <RaceBoard />
      <p className={styles.links}>
        {/* No link without NEXT_PUBLIC_DEMO_SHOW_ID (web/.env.example): a fan has no use for
            the variable's name, so the line just isn't there. */}
        {show && <Link href={`/shows/${show}`}>{t('buy')} →</Link>}
        {/* The organizer flow is slice 2; a link to it now would go nowhere. */}
        <span className={styles.later}>
          {t('own')} <span className={styles.tag}>{t('later')}</span>
        </span>
      </p>
    </>
  );
}
