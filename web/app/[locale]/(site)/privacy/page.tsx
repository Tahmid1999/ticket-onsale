import { getTranslations, setRequestLocale } from 'next-intl/server';
import { MyData } from '@/components/MyData';
import styles from './page.module.css';

const PARAGRAPHS = ['cookie', 'identity', 'payments', 'stripeCookies', 'device', 'retention', 'rateLimit', 'hosting'] as const;

export default async function Privacy({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('privacy');

  return (
    <article className={styles.page}>
      <h1>{t('title')}</h1>
      {PARAGRAPHS.map((p) => (
        <p key={p}>{t.rich(p, { code: (c) => <code>{c}</code> })}</p>
      ))}
      <MyData />
    </article>
  );
}
