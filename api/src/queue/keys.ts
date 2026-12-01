export const qKey = (showId: string) => `q:${showId}`;
// Heartbeats are a sorted set scored by CLOCK ms rather than per-key TTLs: Redis expiry
// cannot follow a FixedClock, so tests could never age a member.
export const qhbKey = (showId: string) => `qhb:${showId}`;
// Scored by the CLOCK ms of admission: the pass runs out ten minutes after it, however
// often the fan polls.
export const admittedKey = (showId: string) => `admitted:${showId}`;
export const MOVED_CHANNEL = 'queue:moved';
export const HEARTBEAT_TTL_MS = 120_000;
// Pre-sale draws stay below this so every post-sale joiner sorts behind them.
export const PRESALE_SPAN = 1e6;
