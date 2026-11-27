import { getTranslations, setRequestLocale } from 'next-intl/server';
import { OpsView } from '@/components/ops/OpsView';

// The ?show= link is read per request; prerendered, it would always come out empty.
export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ show?: string }>;
};

export async function generateMetadata({ params }: Pick<Props, 'params'>) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'ops' });
  return { title: t('title') };
}

export default async function OpsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { show } = await searchParams;
  setRequestLocale(locale);
  return <OpsView initialShow={show} />;
}
