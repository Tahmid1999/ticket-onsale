'use client';

import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL, getSeats, type SeatRow, type SeatStatus } from './api';

export type SeatState = { v: number; seats: Map<string, SeatStatus> };

export type SeatsMsg = {
  from: number;
  v: number;
  changed: [string, SeatStatus][];
};

// Copied from api/src/live/apply-diff.ts: web/ and api/ share no package, and one pure
// function is not worth a workspace. Keep the two in step.
//
// Messages are only valid as a chain: each one starts at the version the last one ended on.
// A mismatch means a batch went missing (reconnect, dropped frame), and patching on top of
// it would show seats as free that are not. The caller must GET /shows/:id/seats instead.
// A message that continues the chain is applied even when v does not move: a commit's seat
// ids can reach Redis after a tick already counted its version bump, and that late batch
// carries the same v. Statuses are the latest at read time, so applying twice is harmless.
export function applyDiff(state: SeatState, msg: SeatsMsg): 'ok' | 'refetch' {
  if (msg.from < state.v && msg.v <= state.v) return 'ok';
  if (msg.from !== state.v) return 'refetch';
  for (const [id, status] of msg.changed) state.seats.set(id, status);
  state.v = msg.v;
  return 'ok';
}

let socket: Socket | undefined;

// One socket per tab. The API reads the fan from the cookie at the handshake, so this must
// not be called before POST /fans/me has set it.
export function liveSocket() {
  socket ??= io(API_URL + '/live', { withCredentials: true });
  return socket;
}

// Rooms are per connection, so every reconnect has to ask to watch again.
export function watchShow(showId: string, onConnect: () => void, s: Socket = liveSocket()) {
  const watch = () => {
    s.emit('watch', { showId });
    onConnect();
  };
  s.on('connect', watch);
  if (s.connected) watch();
  return () => {
    s.off('connect', watch);
  };
}

export type LiveSeats = {
  rows: SeatRow[];
  // A new Map on every change, so it can sit in a dependency list.
  status: Map<string, SeatStatus>;
  refetch: () => Promise<void>;
};

// The seat map as the API last described it. `rows` is fetched once per refetch for the
// static fields; `status` follows the socket.
//
// `ownSocket` is for a page that watches more than one show: a `seats` message does not say
// which show it is for, so two shows on the tab's one socket would patch each other's maps.
// Rooms are per socket, so a socket per show keeps every message unambiguous.
export function useLiveSeats(
  showId: string,
  enabled: boolean,
  ownSocket = false,
): LiveSeats | null {
  const state = useRef<SeatState>({ v: -1, seats: new Map() });
  const [rows, setRows] = useState<SeatRow[] | null>(null);
  const [status, setStatus] = useState<Map<string, SeatStatus>>(new Map());
  const refetchRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let seq = 0;
    // Only the newest request may land: an older response arriving late would roll the
    // map back.
    const refetch = (): Promise<void> => {
      const mine = ++seq;
      return getSeats(showId).then(
        (map) => {
          if (!alive || mine !== seq) return;
          state.current = { v: map.v, seats: new Map(map.seats.map((r) => [r[0], r[2]])) };
          setRows(map.seats);
          setStatus(new Map(state.current.seats));
        },
        () => {
          if (alive && mine === seq) setTimeout(() => alive && void refetch(), 2000);
        },
      );
    };
    refetchRef.current = refetch;

    const onSeats = (msg: SeatsMsg) => {
      // A diff that lands before the first fetch has nothing to apply to.
      if (state.current.v < 0) return;
      if (applyDiff(state.current, msg) === 'refetch') void refetch();
      else setStatus(new Map(state.current.seats));
    };
    const s = ownSocket
      ? io(API_URL + '/live', { withCredentials: true, forceNew: true })
      : liveSocket();
    s.on('seats', onSeats);
    // Fetched once now so the map shows even with no socket, and again on every (re)connect,
    // because diffs sent before the room join never reach this tab.
    const stop = watchShow(showId, () => void refetch(), s);
    if (!s.connected) void refetch();
    return () => {
      alive = false;
      s.off('seats', onSeats);
      stop();
      if (ownSocket) s.disconnect();
    };
  }, [showId, enabled, ownSocket]);

  if (!rows) return null;
  return { rows, status, refetch: () => refetchRef.current() };
}
