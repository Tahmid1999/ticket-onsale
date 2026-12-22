'use client';

import { Button, Input, Select, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { OpsTable } from '@/components/ops/OpsTable';
import { usePoll } from '@/ops-api';
import {
  changeRole,
  createInvite,
  errorCode,
  type Me,
  type Member,
  type Role,
  ROLES,
  setViewAs,
} from '@/org-api';
import styles from './org.module.css';

export function TeamPanel({ me, reload }: { me: Me; reload: () => Promise<void> }) {
  const t = useTranslations('org');
  const locale = useLocale();
  const format = useFormatter();
  const members = usePoll<Member[]>('/org/members', 3000, true);
  const [roles, setRoles] = useState<Record<string, Role>>({});
  const [inviteRole, setInviteRole] = useState<Role>('manager');
  const [link, setLink] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const options = (list: Role[]) => list.map((r) => ({ value: r, label: t(`roles.${r}`) }));

  async function invite() {
    try {
      const { url } = await createInvite(inviteRole);
      setLink(url.replace('/en/org/join', `/${locale}/org/join`));
      setNotice(null);
    } catch {
      setNotice(t('team.inviteFailed'));
    }
  }

  async function change(id: string, role: Role) {
    try {
      await changeRole(id, role);
      setRoles((r) => ({ ...r, [id]: role }));
      setNotice(null);
    } catch (e) {
      setNotice(errorCode(e) === 'last_owner' ? t('team.lastOwner') : t('team.changeFailed'));
    }
  }

  const columns: ColumnsType<Member> = [
    { title: t('team.col.member'), dataIndex: 'label' },
    {
      title: t('team.col.role'),
      render: (_, m) => (
        <Select
          size="small"
          aria-label={t('team.roleOf', { member: m.label })}
          value={roles[m.id] ?? m.role}
          options={options(ROLES)}
          onChange={(r) => void change(m.id, r)}
          style={{ minWidth: 130 }}
        />
      ),
    },
    {
      title: t('team.col.joined'),
      dataIndex: 'joinedAt',
      render: (v: string) => format.dateTime(new Date(v), { dateStyle: 'short', timeStyle: 'medium' }),
    },
    { title: t('team.col.id'), dataIndex: 'id', render: (v: string) => <span className={styles.mono}>{v}</span> },
  ];

  return (
    <>
      <h2 className={styles.section}>{t('team.invite')}</h2>
      <div className={styles.row}>
        <Select
          aria-label={t('team.inviteRole')}
          value={inviteRole}
          options={options(ROLES)}
          onChange={setInviteRole}
          style={{ minWidth: 140 }}
        />
        <Button onClick={() => void invite()}>{t('team.createLink')}</Button>
      </div>
      {link && <Input readOnly aria-label={t('team.link')} value={link} className={styles.link} />}
      {notice && (
        <p role="status" className={styles.note}>
          <Typography.Text type="danger">{notice}</Typography.Text>
        </p>
      )}
      <h2 className={styles.section}>{t('team.members')}</h2>
      <OpsTable<Member>
        label={t('team.members')}
        rowKey="id"
        columns={columns}
        dataSource={members.data ?? []}
        loading={!members.data && !members.down}
        pagination={false}
      />
      <h2 className={styles.section}>{t('viewAs.title')}</h2>
      <p className={styles.note}>{t('viewAs.help')}</p>
      <div className={styles.row}>
        <Select
          aria-label={t('viewAs.pick')}
          value={me.viewAs ?? 'owner'}
          options={options(ROLES)}
          onChange={(r) => setViewAs(r === 'owner' ? null : r).then(reload)}
          style={{ minWidth: 140 }}
        />
      </div>
    </>
  );
}
