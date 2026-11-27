import type { SeatStatus } from '@prisma/client';

export type SeatState = { v: number; seats: Map<string, SeatStatus> };

export type SeatsMsg = {
  from: number;
  v: number;
  changed: [string, SeatStatus][];
};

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
