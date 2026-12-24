import { applyDiff, type SeatsMsg, type SeatState } from './apply-diff';

const state = (v: number): SeatState => ({
  v,
  seats: new Map([
    ['a', 'free'],
    ['b', 'free'],
  ]),
});

const msg = (from: number, v: number, changed: SeatsMsg['changed']) => ({
  showId: 's',
  at: 0,
  from,
  v,
  changed,
});

describe('applyDiff', () => {
  it('applies a diff that continues from the current version', () => {
    const s = state(3);
    expect(applyDiff(s, msg(3, 5, [['a', 'held']]))).toBe('ok');
    expect(s.v).toBe(5);
    expect(s.seats.get('a')).toBe('held');
    expect(s.seats.get('b')).toBe('free');
  });

  it('ignores a diff older than the state', () => {
    const s = state(5);
    expect(applyDiff(s, msg(1, 4, [['a', 'sold']]))).toBe('ok');
    expect(s.v).toBe(5);
    expect(s.seats.get('a')).toBe('free');
  });

  it('applies a diff that ends at the version already reached', () => {
    const s = state(5);
    expect(applyDiff(s, msg(2, 5, [['a', 'held']]))).toBe('ok');
    expect(s.v).toBe(5);
    expect(s.seats.get('a')).toBe('held');
  });

  it('applies a late batch that carries the version already reached', () => {
    const s = state(2);
    expect(applyDiff(s, msg(2, 2, [['b', 'held']]))).toBe('ok');
    expect(s.v).toBe(2);
    expect(s.seats.get('b')).toBe('held');
  });

  it('applies a diff whose range spans the snapshot the client fetched', () => {
    const s = state(3);
    expect(applyDiff(s, msg(1, 8, [['a', 'held']]))).toBe('ok');
    expect(s.v).toBe(8);
    expect(s.seats.get('a')).toBe('held');
  });

  it('asks for a re-fetch when a batch was missed, and changes nothing', () => {
    const s = state(0);
    expect(applyDiff(s, msg(4, 6, [['a', 'held']]))).toBe('refetch');
    expect(s.v).toBe(0);
    expect(s.seats.get('a')).toBe('free');
  });

  // During a sale the version moves on every commit, so a fetched snapshot almost always
  // lands between two ticks: its v is inside the next message's range, never equal to from.
  it('settles a client that joined mid-sale without a single re-fetch', () => {
    const s = state(7);
    const stream = [
      msg(0, 5, [['a', 'held']]),
      msg(5, 10, [['b', 'held']]),
      msg(10, 12, [['a', 'sold']]),
      msg(12, 15, [['b', 'paying']]),
    ];
    expect(stream.map((m) => applyDiff(s, m))).toEqual([
      'ok',
      'ok',
      'ok',
      'ok',
    ]);
    expect(s.v).toBe(15);
    expect(s.seats.get('a')).toBe('sold');
    expect(s.seats.get('b')).toBe('paying');
  });
});
