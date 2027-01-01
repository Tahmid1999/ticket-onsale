import { useCallback, useEffect, useState } from 'react';
import { API_URL } from '@/api';
import { usePoll } from '@/ops-api';

export type Role = 'owner' | 'manager' | 'box_office' | 'door';

export type Me = {
  memberId: string;
  workspaceId: string;
  role: Role;
  effectiveRole: Role;
  viewAs: Role | null;
};

export type Payout = {
  payoutAt: string;
  accountStatus: string;
  orders: { pending: number; sent: number; refunded: number };
  sentCents: number;
};

export type Summary = {
  seatsLeft: number;
  sold: number;
  grossCents: number;
  vatCents: number;
  platformFeeCents: number;
  stripeFeeCents: number;
  refundedCents: number;
  netToOrganizerCents: number;
  payout: Payout;
  sim: { orders: number; sold: number; grossCents: number; refundedCents: number };
};

export type OrgShow = { id: string; title: string; startsAt: string; status: string };

export type StatementShow = {
  showId: string;
  title: string;
  grossCents: number;
  vatCents: number;
  platformFeeCents: number;
  netCents: number;
  paidOutCents: number;
};

export type OrderRow = {
  id: string;
  createdAt: string;
  totalCents: number;
  platformFeeCents: number;
  seats: string[];
  badges: string[];
};

export type AuditRow = {
  id: string;
  at: string;
  actor: string;
  role: string;
  action: string;
  entity: string;
  entityId: string;
  before: unknown;
  after: unknown;
};

export type Member = { id: string; role: Role; label: string; joinedAt: string };

export type ReconRun = {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  ok: boolean;
  matched: number;
  missingInLedger: number;
  missingInStripe: number;
  mismatched: number;
  healed: number;
  items: { kind: string; ref: string; stripeCents: number | null; ledgerCents: number | null }[];
};

export const ROLES: Role[] = ['owner', 'manager', 'box_office', 'door'];

export class OrgError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(API_URL + path, {
    method,
    credentials: 'include',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const text = await res.text();
  const data = (text ? JSON.parse(text) : undefined) as { code?: string } | undefined;
  if (!res.ok) throw new OrgError(res.status, data?.code ?? String(res.status));
  return data as T;
}

export const euro = (locale: string, cents: number) =>
  new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(cents / 100);

export const errorCode = (e: unknown) => (e instanceof OrgError ? e.code : 'network');

export function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'none'>('loading');
  const reload = useCallback(async () => {
    try {
      setMe(await call<Me>('GET', '/org/me'));
      setState('ok');
    } catch {
      setMe(null);
      setState('none');
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { me, state, reload };
}

type Page<K extends string, T> = Record<K, T[]> & { nextCursor: string | null };

// The newest page is polled; older pages are fetched on request and kept until the path changes.
export function useCursorList<T extends { id: string }, K extends string>(
  path: string,
  key: K,
  everyMs: number,
) {
  const first = usePoll<Page<K, T>>(path, everyMs, true);
  const [extra, setExtra] = useState<{ path: string; rows: T[]; next: string | null } | null>(null);
  const older = extra?.path === path ? extra : null;
  const head = first.data?.[key] ?? [];
  const seen = new Set(head.map((r) => r.id));
  const next = older ? older.next : (first.data?.nextCursor ?? null);
  async function more() {
    if (!next) return;
    const page = await call<Page<K, T>>('GET', `${path}?cursor=${next}`);
    setExtra({ path, rows: [...(older?.rows ?? []), ...page[key]], next: page.nextCursor });
  }
  const rows = [...head, ...(older?.rows ?? []).filter((r) => !seen.has(r.id))];
  return { rows, loading: !first.data && !first.down, down: first.down, hasMore: !!next, more };
}

export const createWorkspace = (body: { template: string; title: string; startsAt?: string }) =>
  call<{ workspaceId: string; showId: string; memberId: string }>('POST', '/org/workspaces', body);

export const joinWorkspace = (token: string) =>
  call<{ workspaceId: string; role: Role }>('POST', '/org/join', { token });

export const refundOrder = (id: string) =>
  call<{ refundState: 'done' | 'sending' }>('POST', `/org/orders/${id}/refund`);

export const createInvite = (role: Role) => call<{ url: string }>('POST', '/org/invites', { role });

export const changeRole = (id: string, role: Role) => call<unknown>('PATCH', `/org/members/${id}`, { role });

export const setViewAs = (role: Role | null) => call<unknown>('POST', '/org/view-as', { role });

export const sendBots = (showId: string) => call<{ count: number }>('POST', `/org/shows/${showId}/bots`);

export const loseNextWebhook = () => call<unknown>('POST', '/org/demo/lose-next-webhook');

export const runRecon = () => call<unknown>('POST', '/org/recon/run');

export type DoorDevice = { id: string; label: string; lastSeenAt: string; pending: number };

export type DoorFlag = {
  id: string;
  kind: 'duplicate' | 'override' | 'revoked';
  seat: string;
  door: number;
  deviceLabel: string;
  at: string;
  otherDoor?: number;
  otherDeviceLabel?: string;
  otherAt?: string;
};

export type DoorPanelData = {
  doors: { door: number; sold: number; in: number; devices: DoorDevice[] }[];
  flags: DoorFlag[];
};

export type SampleTicket = {
  kind: 'good' | 'other_door' | 'refunded' | 'forged';
  seat: string;
  door: number;
  text: string;
};

export const createDoorCode = (showId: string) =>
  call<{ code: string; expiresAt: string }>('POST', `/org/shows/${showId}/door-code`);

export const revokeDevice = (showId: string, deviceId: string) =>
  call<void>('POST', `/org/shows/${showId}/devices/${deviceId}/revoke`);

export const sampleTickets = (showId: string) =>
  call<{ door: number; tickets: SampleTicket[] }>('GET', `/org/shows/${showId}/sample-tickets`);
