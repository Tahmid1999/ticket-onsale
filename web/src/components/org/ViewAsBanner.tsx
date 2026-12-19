'use client';

import { Alert, Button, ConfigProvider } from 'antd';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n';
import { type Me, setViewAs } from '@/org-api';
import styles from './org.module.css';

// antd's stock blue is 4.1:1 on white, under the 4.5:1 the page is held to.
const PRIMARY = '#0958d9';

export function ViewAsBanner({ me, reload }: { me: Me; reload: () => Promise<void> }) {
  const t = useTranslations('org');
  if (!me.viewAs) return null;
  return (
    <Alert
      type="warning"
      showIcon
      message={t('viewAs.banner', { role: t(`roles.${me.viewAs}`) })}
      action={
        <Button size="small" onClick={() => setViewAs(null).then(reload)}>
          {t('viewAs.back')}
        </Button>
      }
    />
  );
}

type ShellProps = {
  me: Me | null;
  reload?: () => Promise<void>;
  children: React.ReactNode;
};

export function OrgShell({ me, reload, children }: ShellProps) {
  const t = useTranslations('org');
  return (
    <ConfigProvider theme={{ token: { colorPrimary: PRIMARY } }}>
      <main className={styles.page}>
        <div className={styles.bar}>
          <h1 className={styles.title}>{t('title')}</h1>
          <nav aria-label={t('nav.label')}>
            <ul className={styles.nav}>
              {me && (
                <li>
                  <Link href={`/org/${me.workspaceId}`}>{t('nav.dashboard')}</Link>
                </li>
              )}
              {me?.effectiveRole === 'owner' && (
                <li>
                  <Link href={`/org/${me.workspaceId}/team`}>{t('nav.team')}</Link>
                </li>
              )}
              <li>
                <Link href="/org">{t('nav.create')}</Link>
              </li>
            </ul>
          </nav>
        </div>
        {me && reload && <ViewAsBanner me={me} reload={reload} />}
        {children}
      </main>
    </ConfigProvider>
  );
}
