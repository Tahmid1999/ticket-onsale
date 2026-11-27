import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n';

// Placeholder until the race board lands; it only has to route into the fan flow.
export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('home');
  const show = process.env.NEXT_PUBLIC_DEMO_SHOW_ID;

  return (
    <section>
      <h1>{t('title')}</h1>
      <p>{t('soon')}</p>
      <p>{show ? <Link href={`/shows/${show}`}>{t('buy')} →</Link> : t('noShow')}</p>
    </section>
  );
}
