export type Draw = { delayMs: number; outcome: 'authorize' | 'abandon' };

const between = (rng: () => number, lo: number, hi: number) =>
  Math.round(lo + rng() * (hi - lo));

// Rough shape of a card form: most people pay in seconds, some bounce to a 3DS screen, a few walk away.
// The race has no abandon so bots measure contention, not drop-off.
export function drawAuthorize(rng: () => number, mode: 'real' | 'race'): Draw {
  const r = rng();
  if (mode === 'race') {
    return r < 0.8
      ? { delayMs: between(rng, 1000, 4000), outcome: 'authorize' }
      : { delayMs: between(rng, 15000, 40000), outcome: 'authorize' };
  }
  if (r < 0.7) {
    return { delayMs: between(rng, 1000, 3000), outcome: 'authorize' };
  }
  if (r < 0.95) {
    return { delayMs: between(rng, 3000, 15000), outcome: 'authorize' };
  }
  return { delayMs: between(rng, 3000, 15000), outcome: 'abandon' };
}
