import { splitVat } from './vat';

describe('splitVat', () => {
  it('splits a 7% inclusive price', () => {
    expect(splitVat(5800, 700)).toEqual({ vatCents: 379, netCents: 5421 });
  });
});
