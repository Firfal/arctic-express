/**
 * OWNER: issue #4 follow-up. The two charts of /admin/overview, drawn in SVG.
 */
import type { OverviewData } from "./data";

const MUTED = "#62666D";

type Series = NonNullable<OverviewData["priceSeries"]>;

export function PriceChart({ series }: { series: Series }) {
  const W = 700, H = 150, pl = 8, pr = 60, pt = 14, pb = 22;
  const all = [...series.market, ...series.yours];
  const span = Math.max(...all) - Math.min(...all);
  const pad = Math.max(span * 0.25, 2);
  const lo = Math.min(...all) - pad;
  const hi = Math.max(...all) + pad;
  const n = Math.max(series.yours.length, series.market.length);
  const x = (i: number) => pl + (i * (W - pl - pr)) / Math.max(n - 1, 1);
  const y = (v: number) => pt + ((hi - v) * (H - pt - pb)) / (hi - lo);
  const path = (a: number[]) => "M" + a.map((v, i) => `${x(i)},${y(v)}`).join("L");
  const last = n - 1;
  const yours = series.yours[series.yours.length - 1] ?? 0;
  const market = series.market[series.market.length - 1] ?? 0;
  // Keep the two end labels apart when the prices are close.
  const yoursLabel = y(yours) + 4;
  const marketLabel = Math.abs(y(market) - y(yours)) < 14 ? yoursLabel + 14 : y(market) + 4;
  const fmt = (v: number) => `€${Number.isInteger(v) ? v : v.toFixed(2)}`;
  return (
    <svg width="100%" height="150" viewBox="0 0 700 150" role="img" aria-label={`Your ${series.product} price against the market median`}>
      <line x1={pl} x2={W - pr} y1={H - pb} y2={H - pb} stroke="#23252A" />
      <text x={pl} y={H - 4} fill={MUTED} fontSize={11}>{series.startLabel}</text>
      <text x={W - pr} y={H - 4} fill={MUTED} fontSize={11} textAnchor="end">Today</text>
      <path d={path(series.market)} fill="none" stroke={MUTED} strokeWidth={2} strokeLinejoin="round" />
      <path d={path(series.yours)} fill="none" stroke="#F7F8F8" strokeWidth={2} strokeLinejoin="round" />
      <circle cx={x(last)} cy={y(yours)} r={4} fill="#828FFF" />
      <text x={x(last) + 10} y={yoursLabel} fill="#828FFF" fontWeight={590} fontSize={13}>{fmt(yours)}</text>
      <text x={x(last) + 10} y={marketLabel} fill={MUTED} fontSize={12}>{fmt(market)}</text>
    </svg>
  );
}

export function RevenueBars({ bars }: { bars: OverviewData["revenueBars"] }) {
  const bw = 18;
  const gap = (300 - bw * 7) / 7;
  const bh = 110;
  const max = Math.max(...bars.values, 1);
  const last = bars.values.length - 1;
  const bx = (i: number) => gap / 2 + i * (bw + gap);
  return (
    <svg width="100%" height="150" viewBox="0 0 300 150" role="img" aria-label="Negotiation revenue per day, last 7 days">
      {bars.values.map((v, i) => {
        const h = Math.max((v / max) * bh, 3);
        const fill = i === last ? "#4CB782" : v ? "rgba(76,183,130,0.35)" : "#23252A";
        return (
          <g key={i}>
            <rect x={bx(i)} y={128 - h} width={bw} height={h} rx={4} fill={fill}>
              <title>{`€${v}`}</title>
            </rect>
            <text x={bx(i) + bw / 2} y={146} fill={MUTED} fontSize={11} textAnchor="middle">
              {bars.days[i]}
            </text>
          </g>
        );
      })}
      {bars.values[last] ? (
        <text x={bx(last) + bw / 2} y={128 - Math.max((bars.values[last]! / max) * bh, 3) - 6} fill="#4CB782" fontWeight={590} fontSize={12} textAnchor="middle">
          €{bars.values[last]}
        </text>
      ) : null}
    </svg>
  );
}
