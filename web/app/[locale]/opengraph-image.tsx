import { ImageResponse } from 'next/og';
import { getTranslations } from 'next-intl/server';
import { FLOOR, seatPosition, tierOfPlace } from '@/hall';
import { SECTIONS } from '@/seats';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = 'Ticket on-sale: the seat hall';

const TIER = { 1: '#e0565b', 2: '#e6a23c', 3: '#3fae9f' } as const;
const SCALE = 1.02;

// The hall from above, drawn from the same numbers as the page. The pattern of sold seats is
// fixed so the image never changes between builds; no API call.
export default async function Image({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'site' });
  const seats = SECTIONS.flatMap((s) =>
    Array.from({ length: 10 }, (_, rowIndex) =>
      Array.from({ length: s.seats }, (_, i) => ({ section: s.id, rowIndex, number: i + 1 })),
    ).flat(),
  );
  const left = (size.width - FLOOR.width * SCALE) / 2;
  const top = 182;

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#0e1016', position: 'relative' }}>
        <div style={{ position: 'absolute', left: 64, top: 44, display: 'flex', flexDirection: 'column' }}>
          <div style={{ color: '#eceef3', fontSize: 52, fontWeight: 700, letterSpacing: -1 }}>{t('name')}</div>
          <div style={{ color: '#8d93a3', fontSize: 26, marginTop: 6 }}>{t('tagline')}</div>
        </div>
        <div
          style={{
            position: 'absolute',
            left: left + 190 * SCALE,
            top,
            width: 600 * SCALE,
            height: 56,
            background: '#1c2030',
            borderBottomLeftRadius: 300,
            borderBottomRightRadius: 300,
          }}
        />
        {seats.map((s) => {
          const p = seatPosition(s);
          const sold = (s.rowIndex * 7 + s.number) % 5 < 3;
          return (
            <div
              key={`${s.section}${s.rowIndex}-${s.number}`}
              style={{
                position: 'absolute',
                left: left + p.x * SCALE,
                top: top + p.y * SCALE * 0.7,
                width: 15 * SCALE,
                height: 11,
                borderRadius: 3,
                background: sold ? '#2b303c' : TIER[tierOfPlace(s.section, s.rowIndex)],
              }}
            />
          );
        })}
      </div>
    ),
    size,
  );
}
