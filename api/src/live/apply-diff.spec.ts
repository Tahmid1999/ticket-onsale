import { applyDiff, type SeatState } from './apply-diff';

const state = (v: number): SeatState => ({
  v,
  seats: new Map([
    ['a', 'free'],
    ['b', 'free'],
  ]),
});

describe('applyDiff', () => {
  it('applies a diff that continues from the current version', () => {
    const s = state(3);
    expect(applyDiff(s, { from: 3, v: 5, changed: [['a', 'held']] })).toBe(
      'ok',
    );
    expect(s.v).toBe(5);
    expect(s.seats.get('a')).toBe('held');
    expect(s.seats.get('b')).toBe('free');
  });

  it('ignores a diff that is not newer than the state', () => {
    const s = state(5);
    expect(applyDiff(s, { from: 2, v: 5, changed: [['a', 'held']] })).toBe(
      'ok',
    );
    expect(applyDiff(s, { from: 1, v: 4, changed: [['a', 'sold']] })).toBe(
      'ok',
    );
    expect(s.v).toBe(5);
    expect(s.seats.get('a')).toBe('free');
  });

  it('applies a late batch that carries the version already reached', () => {
    const s = state(2);
    expect(applyDiff(s, { from: 2, v: 2, changed: [['b', 'held']] })).toBe(
      'ok',
    );
    expect(s.v).toBe(2);
    expect(s.seats.get('b')).toBe('held');
  });

  it('asks for a re-fetch when a batch was missed, and changes nothing', () => {
    const s = state(0);
    expect(applyDiff(s, { from: 4, v: 6, changed: [['a', 'held']] })).toBe(
      'refetch',
    );
    expect(s.v).toBe(0);
    expect(s.seats.get('a')).toBe('free');
  });

  it('asks for a re-fetch when the stream restarted behind the state', () => {
    const s = state(3);
    expect(applyDiff(s, { from: 1, v: 8, changed: [['a', 'held']] })).toBe(
      'refetch',
    );
  });
});
