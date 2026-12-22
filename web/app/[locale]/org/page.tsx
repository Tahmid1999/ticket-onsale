import { setRequestLocale } from 'next-intl/server';
import { CreateWorkspace } from '@/components/org/CreateWorkspace';
import { OrgShell } from '@/components/org/ViewAsBanner';

export default async function CreatePage({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  return (
    <OrgShell me={null}>
      <CreateWorkspace />
    </OrgShell>
  );
}
