import { formatInr } from '@/lib/format';

/**
 * Daily spend vs revenue: three lines on one scale. Shopify revenue is the
 * solid brand line, Meta-claimed revenue dashed, spend in amber.
 * Server-safe SVG, no client JS.
 */
const SERIES = [
  { key: 'shopify', label: 'Shopify revenue', color: 'var(--brand)', dash: undefined, width: 2.2 },
  { key: 'meta', label: 'Meta-reported revenue', color: 'var(--trust)', dash: '5 4', width: 1.6 },
  { key: 'spend', label: 'Ad spend', color: 'var(--warning)', dash: undefined, width: 1.8 },
] as const;

export function SpendChart({ dates, spend, metaRevenue, shopifyRevenue, height = 220 }: {
  dates: string[]; spend: number[]; metaRevenue: number[]; shopifyRevenue: number[]; height?: number;
}) {
  const data = { shopify: shopifyRevenue, meta: metaRevenue, spend };
  const max = Math.max(1, ...spend, ...metaRevenue, ...shopifyRevenue) * 1.1;
  const W = 640;
  const H = height;
  const n = dates.length;
  const x = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * W);
  const y = (v: number) => H - (v / max) * (H - 12);
  const path = (d: number[]) => d.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const tickEvery = Math.max(1, Math.ceil(n / 7));
  const label = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-ink-2">
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <svg width="18" height="6" aria-hidden><line x1="0" x2="18" y1="3" y2="3" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash} /></svg>
            {s.label} <span className="num text-ink-3">{formatInr(data[s.key].reduce((a, b) => a + b, 0))}</span>
          </span>
        ))}
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full" style={{ height: H }} role="img" aria-label="Daily ad spend against revenue">
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="var(--border)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
          ))}
          {SERIES.map((s) => (
            <path key={s.key} d={path(data[s.key])} fill="none" stroke={s.color} strokeWidth={s.width} strokeDasharray={s.dash} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          ))}
          {dates.map((d, i) => (
            <rect key={d} x={x(i) - W / n / 2} y={0} width={W / n} height={H} fill="transparent">
              <title>{`${label(d)}: Shopify ${formatInr(shopifyRevenue[i] ?? 0)} · Meta ${formatInr(metaRevenue[i] ?? 0)} · Spend ${formatInr(spend[i] ?? 0)}`}</title>
            </rect>
          ))}
        </svg>
        <span className="num absolute left-0 top-0 rounded bg-surface/80 px-1 text-[11px] text-ink-3">{formatInr(max / 1.1)}</span>
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-ink-3">
        {dates.filter((_, i) => i % tickEvery === 0 || i === n - 1).map((d) => <span key={d}>{label(d)}</span>)}
      </div>
    </div>
  );
}
