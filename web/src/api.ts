export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4130';

export type SeatStatus = 'free' | 'held' | 'paying' | 'sold';
export type Provider = 'stripe' | 'stub';

export type Show = {
  id: string;
  title: string;
  startsAt: string;
  onSaleAt: string;
  kind: 'onsale' | 'race';
  venue: { id: string; name: string };
  prices: { label: string; cents: number }[];
  holdMs: number;
  payingMs: number;
};

// Positional, as the API sends it: id, label, status, priceCents, door.
export type SeatRow = [string, string, SeatStatus, number, number];

export type Hold = {
  holdId: string;
  seatIds: string[];
  status: 'held' | 'paying';
  heldUntil: string | null;
  payingUntil: string | null;
};

export type QueueMe =
  | { state: 'admitted'; pass: string }
  | { state: 'waiting'; position: number; aheadOf: number; etaSec: number };

export type Ticket = { id: string; label: string; door: number; qr: string };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: { error?: string; seatIds?: string[]; holdId?: string },
  ) {
    super(body.error ?? `HTTP ${status}`);
  }
}

async function call<T>(
  method: string,
  path: string,
  opts: { body?: unknown; pass?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.pass) headers['x-admission'] = opts.pass;
  const res = await fetch(API_URL + path, {
    method,
    headers,
    credentials: 'include',
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    cache: 'no-store',
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new ApiError(res.status, data ?? {});
  return data as T;
}

let fan: Promise<{ id: string; displayName: string }> | undefined;

// Two calls before the cookie exists would make two guests, and the second Set-Cookie wins.
export function ensureFan() {
  fan ??= call<{ id: string; displayName: string }>('POST', '/fans/me').catch((e) => {
    fan = undefined;
    throw e;
  });
  return fan;
}

export const exportMe = () => call<unknown>('GET', '/fans/me/export');

export async function deleteMe() {
  await call<void>('DELETE', '/fans/me');
  // The next ensureFan has to make a new guest.
  fan = undefined;
}

export const getShow = (id: string) => call<Show>('GET', `/shows/${id}`);

export const getSeats = (id: string) =>
  call<{ v: number; seats: SeatRow[] }>('GET', `/shows/${id}/seats`);

export const joinQueue = (showId: string) =>
  call<{ position: number }>('POST', `/queue/${showId}/join`);

export const queueMe = (showId: string) => call<QueueMe>('GET', `/queue/${showId}/me`);

export const takeHold = (showId: string, seatIds: string[], pass: string) =>
  call<{ holdId: string; seatIds: string[]; heldUntil: string }>('POST', `/shows/${showId}/holds`, {
    body: { seatIds },
    pass,
  });

export async function myHold(showId: string): Promise<Hold | null> {
  try {
    return await call<Hold>('GET', `/holds/mine?show=${showId}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export const releaseHold = (holdId: string) => call<void>('DELETE', `/holds/${holdId}`);

export type IntentStatus =
  | 'requires_payment_method'
  | 'requires_action'
  | 'processing'
  | 'requires_capture'
  | 'succeeded'
  | 'canceled';

export type Payment = { clientSecret: string; provider: Provider; status: IntentStatus };

export const pay = (holdId: string) => call<Payment>('POST', `/holds/${holdId}/pay`);

export const confirmed = (holdId: string) => call<void>('POST', `/holds/${holdId}/confirmed`);

// The stub's intent id is the client secret up to `_secret`, the same shape Stripe uses.
export const stubAuthorize = (clientSecret: string) =>
  call<{ status: string }>(
    'POST',
    `/stub/intents/${clientSecret.slice(0, clientSecret.indexOf('_secret'))}/authorize`,
  );

export const myTickets = (showId: string) => call<Ticket[]>('GET', `/tickets/mine?show=${showId}`);

export type RaceStore = {
  showId: string;
  sold: number;
  seats: number;
  oversold: number;
  chargedForLostSeat: number;
  // Seat id and ticket count, for seats sold more than once (naive store only).
  doubled: [string, number][];
  // [seconds from start, seats sold, tickets issued], cumulative, every 5 s.
  timeline: [number, number, number][];
};

export type RaceView =
  | { state: 'idle' }
  | {
      state: 'running' | 'done';
      raceId: string;
      startedAt: string;
      stores: { naive: RaceStore; real: RaceStore };
    };

export const raceNow = () => call<RaceView>('GET', '/race/current');

export const startRace = () =>
  call<{ raceId: string; shows: { naive: string; real: string } }>('POST', '/race');
