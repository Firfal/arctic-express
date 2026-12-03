/**
 * OWNER: issue #4 follow-up. The two charts of /admin/overview, drawn in SVG.
 */
import { PRICE_SERIES, REVENUE_BARS } from "./data";

const MUTED = "#62666D";

export function PriceChart() {
  const W = 700, H = 150, pl = 8, pr = 60, pt = 14, pb = 22, lo = 80, hi = 92;
  const x = (i: number) => pl + (i * (W - pl - pr)) / 13;
  const y = (v: number) => pt + ((hi - v) * (H - pt - pb)) / (hi - lo);
  const path = (a: number[]) => "M" + a.map((v, i) => `${x(i)},${y(v)}`).join("L");
  return (
    <svg width="100%" height="150" viewBox="0 0 700 150" role="img" aria-label="Your price against the market median, last 14 days">
      <line x1={pl} x2={W - pr} y1={H - pb} y2={H - pb} stroke="#23252A" />
      <text x={pl} y={H - 4} fill={MUTED} fontSize={11}>Nov 20</text>
      <text x={W - pr} y={H - 4} fill={MUTED} fontSize={11} textAnchor="end">Today</text>
      <path d={path(PRICE_SERIES.market)} fill="none" stroke={MUTED} strokeWidth={2} strokeLinejoin="round" />
      <path d={path(PRICE_SERIES.yours)} fill="none" stroke="#F7F8F8" strokeWidth={2} strokeLinejoin="round" />
      <circle cx={x(13)} cy={y(85)} r={4} fill="#828FFF" />
      <text x={x(13) + 10} y={y(85) + 4} fill="#828FFF" fontWeight={590} fontSize={13}>€85</text>
      <text x={x(13) + 10} y={y(84) + 18} fill={MUTED} fontSize={12}>€84</text>
    </svg>
  );
}

export function RevenueBars() {
  const bw = 18;
  const gap = (300 - bw * 7) / 7;
  const bh = 110;
  const max = Math.max(...REVENUE_BARS.values);
  const last = REVENUE_BARS.values.length - 1;
  const bx = (i: number) => gap / 2 + i * (bw + gap);
  return (
    <svg width="100%" height="150" viewBox="0 0 300 150" role="img" aria-label="Negotiation revenue per day, last 7 days">
      {REVENUE_BARS.values.map((v, i) => {
        const h = Math.max((v / max) * bh, 3);
        const fill = i === last ? "#4CB782" : v ? "rgba(76,183,130,0.35)" : "#23252A";
        return (
          <g key={i}>
            <rect x={bx(i)} y={128 - h} width={bw} height={h} rx={4} fill={fill} />
            <text x={bx(i) + bw / 2} y={146} fill={MUTED} fontSize={11} textAnchor="middle">
              {REVENUE_BARS.days[i]}
            </text>
          </g>
        );
      })}
      <text x={bx(last) + bw / 2} y={12} fill="#4CB782" fontWeight={590} fontSize={12} textAnchor="middle">
        €{REVENUE_BARS.values[last]}
      </text>
    </svg>
  );
}
