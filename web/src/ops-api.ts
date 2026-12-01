import { useEffect, useState } from 'react';
import { API_URL } from '@/api';

export type SeatCounts = { free: number; held: number; paying: number; sold: number };

export type OpsShow = {
  id: string;
  title: string;
  workspace: string;
  mode: 'real' | 'naive';
  kind: 'onsale' | 'race';
  startsAt: string;
  onSaleAt: string;
  seats: SeatCounts;
};

export type OpsSales = SeatCounts & {
  grossCents: number;
  vatCents: number;
  platformFeeCents: number;
  stripeFeeCents: number;
  orders: {
    id: string;
    fan: string;
    seats: string[];
    totalCents: number;
    platformFeeCents: number;
    payment: 'authorized' | 'captured' | 'capture_failed';
    isSimulated: boolean;
    createdAt: string;
  }[];
};

export type OpsHold = {
  id: string;
  show: string;
  fan: string;
  status: 'held' | 'paying';
  provider: 'stripe' | 'stub';
  seats: string[];
  heldUntil: string | null;
  payingUntil: string | null;
  createdAt: string;
};

export type OpsWebhooks = {
  duplicates: number;
  events: {
    id: string;
    source: 'stripe' | 'stub';
    type: string;
    receivedAt: string;
    processedAt: string | null;
    result: string | null;
  }[];
};

export type OpsLedger = {
  transactions: {
    txnId: string;
    ref: string;
    createdAt: string;
    lines: { account: string; workspace: string | null; amountCents: number; sim: boolean }[];
  }[];
  balances: Record<string, number>;
};

type Counters = { showId: string; sold: number; oversold: number; chargedForLostSeat: number };
export type OpsRace = { startedAt: string; naive: Counters; real: Counters };

// Polls only while its tab is the open one, so five tabs are not five timers.
export function usePoll<T>(path: string, everyMs: number, enabled: boolean) {
  const [data, setData] = useState<T | null>(null);
  const [down, setDown] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    async function load() {
      try {
        const res = await fetch(`${API_URL}${path}`, { credentials: 'include' });
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as T;
        if (live) {
          setData(body);
          setDown(false);
        }
      } catch {
        if (live) setDown(true);
      }
    }
    void load();
    const timer = setInterval(load, everyMs);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [path, everyMs, enabled]);
  return { data, down };
}

export async function adminMe() {
  const res = await fetch(`${API_URL}/ops/me`, { credentials: 'include' });
  return ((await res.json()) as { admin: boolean }).admin;
}

export async function adminLogin(password: string) {
  const res = await fetch(`${API_URL}/ops/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  return res.status;
}

export async function resetRace() {
  const res = await fetch(`${API_URL}/ops/race/reset`, {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) throw new Error(String(res.status));
  return ((await res.json()) as { cleared: number }).cleared;
}
