import { setRequestLocale } from 'next-intl/server';
import { ShowFlow } from '@/components/ShowFlow';

export default async function ShowPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return <ShowFlow showId={id} />;
}
