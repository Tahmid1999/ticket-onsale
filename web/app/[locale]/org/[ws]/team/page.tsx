'use client';

import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { OrgShell } from '@/components/org/ViewAsBanner';
import { TeamPanel } from '@/components/org/TeamPanel';
import { useMe } from '@/org-api';

export default function TeamPage() {
  const t = useTranslations('org');
  const { ws } = useParams<{ ws: string }>();
  const { me, state, reload } = useMe();
  const here = me?.workspaceId === ws;
  return (
    <OrgShell me={here ? me : null} reload={reload}>
      {state === 'loading' && <p>{t('loading')}</p>}
      {state === 'none' && <p role="alert">{t('signedOut')}</p>}
      {state === 'ok' && !here && <p role="alert">{t('otherWorkspace')}</p>}
      {me && here && me.effectiveRole !== 'owner' && <p role="alert">{t('team.ownersOnly')}</p>}
      {me && here && me.effectiveRole === 'owner' && <TeamPanel me={me} reload={reload} />}
    </OrgShell>
  );
}
