'use client';

import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL, getSeats, type SeatRow, type SeatStatus } from './api';

export type SeatState = { v: number; seats: Map<string, SeatStatus> };

// `showId` because one socket can watch several shows (the race page watches two).
export type SeatsMsg = {
  showId: string;
  at: number;
  from: number;
  v: number;
  changed: [string, SeatStatus][];
};

// Copied from api/src/live/apply-diff.ts: web/ and api/ share no package, and one pure
// function is not worth a workspace. Keep the two in step.
//
// A message carries the latest status of its seats as of version v, read in the same
// snapshot as v; the client's map is a snapshot as of state.v. So:
// - v below the client's version: older than what the client has, ignored.
// - from above the client's version: changes between the two were never seen (reconnect,
//   dropped frame), and patching on top would show seats as free that are not. The caller
//   must GET /shows/:id/seats instead.
// - otherwise the message covers the client's version and is newer or equal, so applying
//   it is safe. A snapshot fetched mid-sale nearly always lands inside a message's range,
//   and demanding from === v there would re-fetch on every tick. Equal v is applied too: a
//   commit's seat ids can reach Redis after a tick already counted its version bump, and
//   that late batch carries the same v.
export function applyDiff(state: SeatState, msg: SeatsMsg): 'ok' | 'refetch' {
  if (msg.v < state.v) return 'ok';
  if (msg.from > state.v) return 'refetch';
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

// The handshake tied the socket to a guest; once that guest is gone the next one reconnects.
export function dropSocket() {
  socket?.disconnect();
  socket = undefined;
}

// A socket of the caller's own, closed with `disconnect()`. The race page opens one for both
// of its maps instead of the tab's: a race viewer has no fan cookie yet, and the tab's socket
// must be opened after POST /fans/me or a show page reached from there gets no queue pushes.
export function pageSocket() {
  return io(API_URL + '/live', { withCredentials: true, forceNew: true });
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
// static fields; `status` follows the socket, the tab's unless one is passed in.
export function useLiveSeats(
  showId: string,
  enabled: boolean,
  socket?: Socket,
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
      // A socket watching two shows hears both; a diff before the first fetch has nothing
      // to apply to.
      if (msg.showId !== showId || state.current.v < 0) return;
      if (applyDiff(state.current, msg) === 'refetch') void refetch();
      else setStatus(new Map(state.current.seats));
    };
    const s = socket ?? liveSocket();
    s.on('seats', onSeats);
    // Fetched once now so the map shows even with no socket, and again on every (re)connect,
    // because diffs sent before the room join never reach this tab.
    const stop = watchShow(showId, () => void refetch(), s);
    if (!s.connected) void refetch();
    return () => {
      alive = false;
      s.off('seats', onSeats);
      stop();
    };
  }, [showId, enabled, socket]);

  if (!rows) return null;
  return { rows, status, refetch: () => refetchRef.current() };
}
