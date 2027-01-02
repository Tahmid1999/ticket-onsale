import type { SeatStatus } from '@prisma/client';

export type SeatState = { v: number; seats: Map<string, SeatStatus> };

// `showId` because one socket can watch several shows (the race page watches two).
export type SeatsMsg = {
  showId: string;
  at: number;
  from: number;
  v: number;
  changed: [string, SeatStatus][];
};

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
