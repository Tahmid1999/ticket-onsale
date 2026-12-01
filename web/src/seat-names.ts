import { useFormatter, useTranslations } from 'next-intl';
import type { SeatLook, SeatView } from './seats';

export function useSeatNames() {
  const t = useTranslations('map');
  const format = useFormatter();
  const money = (cents: number) =>
    format.number(cents / 100, { style: 'currency', currency: 'EUR' });
  const parts = (s: SeatView) => ({ section: s.section, row: s.row, number: s.number });
  return {
    money,
    short: (s: SeatView) => t('short', parts(s)),
    // `watch` names states from the outside (`paying`), for a map nobody is buying on.
    // `times` is how many tickets a sold seat carries; above one only the naive store does it.
    full: (s: SeatView, look: SeatLook, states: 'state' | 'watch' = 'state', times = 1) =>
      t('seat', {
        ...parts(s),
        price: money(s.priceCents),
        state: times > 1 ? t('soldTimes', { count: times }) : t(`${states}.${look}`),
      }),
    list: (seats: SeatView[]) => seats.map((s) => t('short', parts(s))).join('; '),
  };
}
