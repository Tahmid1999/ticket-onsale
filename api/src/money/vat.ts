export function splitVat(grossCents: number, vatBps: number) {
  const vatCents = Math.round((grossCents * vatBps) / (10000 + vatBps));
  return { vatCents, netCents: grossCents - vatCents };
}
