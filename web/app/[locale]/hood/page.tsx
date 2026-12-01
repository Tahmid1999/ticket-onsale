import { getTranslations, setRequestLocale } from 'next-intl/server';
import { HoodLog } from '@/components/HoodLog';
import './hood.css';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'hood' });
  return { title: t('title') };
}

export default async function HoodPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <HoodLog />;
}
