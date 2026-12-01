import { getTranslations, setRequestLocale } from 'next-intl/server';
import { RaceBoard } from '@/components/RaceBoard';
import { API_URL } from '@/api';
import { Link } from '@/i18n';
import styles from './page.module.css';

// The seeded show changes every Monday, so its id is read per request; a prerendered page
// would keep last week's.
export const dynamic = 'force-dynamic';

async function demoShowId() {
  try {
    const res = await fetch(`${API_URL}/shows/demo`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    return res.ok ? ((await res.json()) as { id: string }).id : null;
  } catch {
    // An API that is down must not take the race page with it.
    return null;
  }
}

export default async function Race({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('race');
  const show = await demoShowId();

  return (
    <>
      <h1 className={styles.title}>{t('title')}</h1>
      <p className={styles.intro}>{t('intro')}</p>
      <p className={styles.compressed}>{t('compressed')}</p>
      <RaceBoard />
      <p className={styles.links}>
        {/* No demo show, no link and no message: a fan has nothing to do about it. */}
        {show && (
          <Link href={`/shows/${show}`} className={styles.buy}>
            {t('buy')} →
          </Link>
        )}
        {/* The organizer flow is slice 2; a link to it now would go nowhere. */}
        <span className={styles.later}>
          {t('own')} <span className={styles.tag}>{t('later')}</span>
        </span>
      </p>
    </>
  );
}
