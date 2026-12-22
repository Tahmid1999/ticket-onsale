import { setRequestLocale } from 'next-intl/server';
import { JoinWorkspace } from '@/components/org/JoinWorkspace';
import { OrgShell } from '@/components/org/ViewAsBanner';

// The invite token is read per request.
export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ t?: string }>;
};

export default async function JoinPage({ params, searchParams }: Props) {
  setRequestLocale((await params).locale);
  const { t } = await searchParams;
  return (
    <OrgShell me={null}>
      <JoinWorkspace token={t} />
    </OrgShell>
  );
}
