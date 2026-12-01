import { drawAuthorize } from './stub-latency';

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shares(mode: 'real' | 'race') {
  const rng = mulberry32(7);
  const n = 10000;
  let fast = 0;
  let slow = 0;
  let abandon = 0;
  for (let i = 0; i < n; i++) {
    const d = drawAuthorize(rng, mode);
    if (d.outcome === 'abandon') abandon++;
    else if (d.delayMs < (mode === 'real' ? 3000 : 4000)) fast++;
    else slow++;
  }
  return { fast: fast / n, slow: slow / n, abandon: abandon / n };
}

describe('drawAuthorize', () => {
  it('real: 70% fast, 25% 3DS, 5% abandon within 3%', () => {
    const s = shares('real');
    expect(Math.abs(s.fast - 0.7)).toBeLessThan(0.03);
    expect(Math.abs(s.slow - 0.25)).toBeLessThan(0.03);
    expect(Math.abs(s.abandon - 0.05)).toBeLessThan(0.03);
  });

  it('race: 80% fast, 20% slow, never abandons', () => {
    const s = shares('race');
    expect(Math.abs(s.fast - 0.8)).toBeLessThan(0.03);
    expect(Math.abs(s.slow - 0.2)).toBeLessThan(0.03);
    expect(s.abandon).toBe(0);
  });

  it('keeps delays inside the stated bands', () => {
    const rng = mulberry32(11);
    for (let i = 0; i < 2000; i++) {
      const r = drawAuthorize(rng, 'real');
      expect(r.delayMs).toBeGreaterThanOrEqual(1000);
      expect(r.delayMs).toBeLessThanOrEqual(15000);
      const k = drawAuthorize(rng, 'race');
      expect(k.delayMs).toBeGreaterThanOrEqual(1000);
      expect(k.delayMs).toBeLessThanOrEqual(40000);
    }
  });
});
