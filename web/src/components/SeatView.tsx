import { sightline } from '@/hall';
import type { SeatView as Seat } from '@/seats';

// A rough drawing of the stage from one seat: further back, the stage is smaller and sits
// higher; further to the side, it slides the other way; every row in front is a row of
// heads. Worked out from the seat's place in the hall, not a photo of some other theatre.
export function SeatView({ seat }: { seat: Seat }) {
  const { depth, offset, rowsInFront } = sightline(seat);
  const w = 200 - depth * 90;
  const cx = 120 - offset * 55;
  const y = 22 + depth * 22;
  const h = 44 - depth * 16;
  const dot = 5 - depth * 2;
  const heads = [];
  for (let k = Math.min(rowsInFront, 6) - 1; k >= 0; k--) {
    // k = 0 is the row just in front: biggest, lowest.
    const ry = 11 - k;
    for (let j = -4; j <= 4; j++) {
      heads.push(
        <ellipse
          key={`${k}:${j}`}
          cx={120 + j * (34 - k * 2) - offset * 10 + (k % 2) * 16}
          cy={122 - k * 8}
          rx={16 - k * 1.6}
          ry={ry}
          fill={k === 0 ? '#2a2f3b' : '#232733'}
        />,
      );
    }
  }
  return (
    <svg viewBox="0 0 240 120" role="presentation" focusable="false">
      <rect x={cx - w / 2 - 10} y={y - 10} width={w + 20} height={h + 18} rx={2} fill="#1a1d27" />
      <rect x={cx - w / 2} y={y} width={w} height={h} rx={3} fill="#3a3f52" />
      <rect x={cx - w / 2} y={y + h} width={w} height={6} fill="#4b5168" />
      <circle cx={cx - w * 0.18} cy={y + h * 0.55} r={dot} fill="#e6e8ee" />
      <circle cx={cx + w * 0.12} cy={y + h * 0.6} r={dot} fill="#e6e8ee" />
      {heads}
    </svg>
  );
}
