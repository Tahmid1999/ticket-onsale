import { AntdRegistry } from '@ant-design/nextjs-registry';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'org' });
  return { title: t('title') };
}

// antd lives under this segment and the ops one, so the fan pages never download it.
export default function OrgLayout({ children }: { children: React.ReactNode }) {
  return <AntdRegistry>{children}</AntdRegistry>;
}
