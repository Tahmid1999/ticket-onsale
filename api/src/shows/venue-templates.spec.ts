import {
  arena1200,
  club200,
  theatre500,
  type SeatSpec,
} from './venue-templates';

const prices = (seats: SeatSpec[]) =>
  [...new Set(seats.map((s) => s.priceCents))].sort((a, b) => b - a);

describe('venue templates', () => {
  it.each([
    ['club200', club200, 200],
    ['theatre500', theatre500, 500],
    ['arena1200', arena1200, 1200],
  ])('%s has %i seats with unique labels', (_name, make, count) => {
    const seats = make();
    expect(seats).toHaveLength(count);
    expect(new Set(seats.map((s) => s.label)).size).toBe(count);
  });

  it('club is one section, door 1, flat 35.00', () => {
    const seats = club200();
    expect(new Set(seats.map((s) => s.section))).toEqual(new Set(['S']));
    expect(new Set(seats.map((s) => s.door))).toEqual(new Set([1]));
    expect(prices(seats)).toEqual([3500]);
  });

  it('arena prices rows A-F, G-N and O-T at 79, 59 and 39 across four doors', () => {
    const seats = arena1200();
    expect(prices(seats)).toEqual([7900, 5900, 3900]);
    expect(new Set(seats.map((s) => s.door))).toEqual(new Set([1, 2, 3, 4]));
    const at = (row: string) =>
      seats.find((s) => s.section === 'B' && s.row === row)!;
    expect(at('F').priceCents).toBe(7900);
    expect(at('G').priceCents).toBe(5900);
    expect(at('N').priceCents).toBe(5900);
    expect(at('O').priceCents).toBe(3900);
    expect(at('T').label).toBe('B-20-01');
  });
});
