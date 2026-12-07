import { BRAND } from '@/lib/brand';
import { Download } from 'lucide-react';
import { BrandMark, BRAND_COLOR } from '@/components/brand/IntegrationLogo';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { compareKpis, change } from '@/lib/commerce/kpis';
import { dailySeries } from '@/lib/analytics/daily';
import { RANGE_OPTIONS, axisLabels, dayKey, fmtDay, resolveRange } from '@/lib/analytics/range';
import { averageRetention } from '@/lib/analytics/cohorts';
import { weekly } from '@/lib/analytics/csv';
import {
  checkoutProviders, cohortRetention, discountCodes, newVsReturning, paymentSplit, repeatTiming,
  topCities, topPincodes, topProducts, utmMediums, utmSources,
} from '@/lib/analytics/queries';
import { formatCount, formatInr } from '@/lib/format';
import Store from '@/models/Store';
import { AreaChart, BarList, Bars, Button, Card, DataTable, EmptyState, Grid, LinkTabs, PageHeader, ShareBar, StatGrid, cx } from '@/components/ui/kit';
import { Hl } from '@/components/ui/story';

export const metadata = { title: 'Analytics' };
export const dynamic = 'force-dynamic';

const PALETTE = ['var(--brand)', 'var(--trust)', 'var(--warning)', 'var(--tier-loyal)', 'var(--tier-new)', 'var(--tier-risk)', 'var(--text-4)'];
const PROVIDER_LABEL: Record<string, string> = { shopify: 'Shopify checkout', gokwik: 'GoKwik', shiprocket: 'Shiprocket Checkout', razorpay: 'Razorpay Magic', hosted: `${BRAND.name} checkout` };
const pct = (n: number) => `${Math.round(n * 100)}%`;

type SP = { range?: string; from?: string; to?: string };

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireWorkspace();
  const sp = await searchParams;
  const settings = await getSettings(ctx.workspaceId);
  const tz = settings.timezone || 'Asia/Kolkata';
  const r = resolveRange(sp, tz);
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as Array<[string, string]>).toString();

  const header = (
    <PageHeader
      icon={G.Analytics}
      title="Analytics"
      description={<>Revenue, customers and channels for <b>{r.label.toLowerCase()}</b>, compared with the period before. All figures are net of refunds and exclude cancelled orders.</>}
      actions={<a href={`/app/analytics/export?${qs}`} download className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-surface px-3 text-[13px] font-medium shadow-[var(--shadow-sm)] ring-1 ring-line-strong hover:bg-surface-2"><Download className="size-3.5" />Export daily CSV</a>}
    >
      <RangeBar r={r} sp={sp} />
    </PageHeader>
  );

  const hasStore = await Store.exists({ workspaceId: ctx.ws, uninstalledAt: { $exists: false } });
  if (!hasStore) {
    return <div>{header}<Card><EmptyState icon={G.Analytics} title="No store connected yet" body="Analytics reads your Shopify orders. Connect your store and your history imports automatically." action={<Button variant="primary" href="/app/settings">Connect Shopify</Button>} /></Card></div>;
  }

  const [kpis, series, prevSeries, nvr, pay, providers, sources, mediums, products, byUnits, discounts, cohorts, timing, cities, pins] = await Promise.all([
    compareKpis(ctx.workspaceId, r.start, r.end, r.prevStart),
    dailySeries(ctx.workspaceId, r.start, r.end, tz),
    dailySeries(ctx.workspaceId, r.prevStart, r.prevEnd, tz),
    newVsReturning(ctx.workspaceId, r.start, r.end),
    paymentSplit(ctx.workspaceId, r.start, r.end),
    checkoutProviders(ctx.workspaceId, r.start, r.end),
    utmSources(ctx.workspaceId, r.start, r.end),
    utmMediums(ctx.workspaceId, r.start, r.end),
    topProducts(ctx.workspaceId, r.start, r.end, 10, 'revenue'),
    topProducts(ctx.workspaceId, r.start, r.end, 8, 'units'),
    discountCodes(ctx.workspaceId, r.start, r.end),
    cohortRetention(ctx.workspaceId, tz),
    repeatTiming(ctx.workspaceId),
    topCities(ctx.workspaceId, r.start, r.end),
    topPincodes(ctx.workspaceId, r.start, r.end),
  ]);
  const c = kpis.current;
  const p = kpis.previous;
  const days = series.map((d) => d.day);
  const long = series.length > 45;
  const trend = long ? weekly(series, (d) => [d.orders, d.codOrders, d.prepaidOrders]) : series.map((d) => ({ day: d.day, values: [d.orders, d.codOrders, d.prepaidOrders] }));
  const codShareTrend = trend.map((t) => (t.values[1]! + t.values[2]! ? t.values[1]! / (t.values[1]! + t.values[2]!) : 0));
  const avg = averageRetention(cohorts);
  const payGet = (k: string) => pay.find((x) => x.key === k) ?? { orders: 0, revenue: 0 };
  const discountShare = c.orders ? discounts.ordersWithCode / c.orders : 0;

  return (
    <div>
      {header}
      <div className="flex flex-col gap-5">
        <StatGrid items={[
          { label: 'Net revenue', value: formatInr(c.revenue), delta: change(c.revenue, p.revenue), spark: series.map((d) => d.revenue) },
          { label: 'Orders', value: formatCount(c.orders), delta: change(c.orders, p.orders), spark: series.map((d) => d.orders) },
          { label: 'Average order value', value: c.orders ? formatInr(c.aov) : '–', delta: change(c.aov, p.aov) },
          { label: 'Paid by COD', value: c.orders ? pct(c.codShare) : '–', delta: change(c.codShare, p.codShare), invert: true },
        ]} />

        {c.orders === 0 ? (
          <Card><EmptyState icon={G.Analytics} title="No orders in this range" body="Pick a longer range, or check the import status in Settings." action={<Button href="/app/analytics?range=12m">Last 12 months</Button>} /></Card>
        ) : (
          <>
            <Card title="Revenue by day" description={<>Solid line: {r.label.toLowerCase()}. Dashed: the {r.days} days before ({formatInr(p.revenue)}).</>}>
              <AreaChart data={series.map((d) => d.revenue)} compare={prevSeries.map((d) => d.revenue)} labels={axisLabels(days)} format={formatInr} height={220} />
            </Card>

            <Grid cols={2}>
              <Card title={long ? 'Orders by week' : 'Orders by day'}>
                <Bars data={trend.map((t) => t.values[0]!)} labels={axisLabels(trend.map((t) => t.day), 5)} format={(v) => `${formatCount(v)} orders`} highlightLast />
              </Card>
              <Card title="New vs returning" description="Revenue from first orders vs repeat orders">
                <ShareBar parts={[{ label: 'New customers', value: nvr.new.revenue, color: 'var(--tier-new)' }, { label: 'Returning', value: nvr.returning.revenue, color: 'var(--brand)' }]} />
                <dl className="mt-5 grid grid-cols-2 gap-4 text-[13px]">
                  <div><dt className="text-ink-3">New</dt><dd className="num mt-0.5 text-[17px] font-semibold">{formatInr(nvr.new.revenue)}</dd><dd className="num text-ink-3">{formatCount(nvr.new.orders)} orders</dd></div>
                  <div><dt className="text-ink-3">Returning</dt><dd className="num mt-0.5 text-[17px] font-semibold">{formatInr(nvr.returning.revenue)}</dd><dd className="num text-ink-3">{formatCount(nvr.returning.orders)} orders</dd></div>
                </dl>
              </Card>
            </Grid>

            <Grid cols={2}>
              <Card title="Payment mix" description={<>COD share of orders {long ? 'per week' : 'per day'} below</>}>
                <ShareBar parts={[
                  { label: 'Prepaid', value: payGet('prepaid').orders, color: 'var(--brand)' },
                  { label: 'Cash on delivery', value: payGet('cod').orders, color: 'var(--warning)' },
                  { label: 'Unknown', value: payGet('unknown').orders, color: 'var(--text-4)' },
                ]} />
                <div className="mt-5"><Bars data={codShareTrend.map((v) => Math.round(v * 100))} labels={axisLabels(trend.map((t) => t.day), 5)} format={(v) => `${v}% COD`} height={110} /></div>
              </Card>
              <Card title="Checkout used" description="Which checkout took the order">
                <ShareBar parts={providers.map((x, i) => ({ label: PROVIDER_LABEL[x.key] ?? x.key, value: x.orders, color: BRAND_COLOR[x.key as keyof typeof BRAND_COLOR] ?? PALETTE[i % PALETTE.length]! }))} />
                <div className="mt-5"><BarList items={providers.map((x) => ({ label: <BrandMark id={x.key} label={PROVIDER_LABEL[x.key] ?? x.key} />, value: x.revenue, hint: `${formatCount(x.orders)} orders` }))} format={formatInr} /></div>
              </Card>
            </Grid>

            <Grid cols={2}>
              <Card title="Revenue by UTM source" description="From the landing URL of each order. Blank means no UTM tag.">
                <BarList items={sources.map((x) => ({ label: x.key || 'Direct / untagged', value: x.revenue, hint: `${formatCount(x.orders)} orders` }))} format={formatInr} />
              </Card>
              <Card title="Revenue by channel (UTM medium)">
                <BarList items={mediums.map((x) => ({ label: x.key || 'Untagged', value: x.revenue, hint: `${formatCount(x.orders)} orders` }))} format={formatInr} />
              </Card>
            </Grid>

            <Grid cols={2}>
              <Card title="Top products by revenue" pad={false}>
                <DataTable
                  rows={products}
                  rowKey={(x) => x.key}
                  empty="No line items on these orders."
                  columns={[
                    { key: 't', label: 'Product', render: (x) => <span className="line-clamp-1">{x.title}</span> },
                    { key: 'u', label: 'Units', align: 'right', render: (x) => formatCount(x.units) },
                    { key: 'r', label: 'Revenue', align: 'right', render: (x) => formatInr(x.revenue) },
                  ]}
                />
              </Card>
              <Card title="Top products by units">
                <BarList items={byUnits.map((x) => ({ label: x.title, value: x.units }))} format={(v) => `${formatCount(v)} units`} empty="No line items on these orders." />
              </Card>
            </Grid>

            <Card title="Discount codes" description={<><Hl>{pct(discountShare)}</Hl> of orders used a code</>} pad={false}>
              <DataTable
                rows={discounts.rows}
                rowKey={(x) => x.code}
                empty="No discount codes were used in this range."
                columns={[
                  { key: 'c', label: 'Code', render: (x) => <span className="font-mono text-[12.5px]">{x.code}</span> },
                  { key: 'o', label: 'Orders', align: 'right', render: (x) => formatCount(x.orders) },
                  { key: 'r', label: 'Revenue', align: 'right', render: (x) => formatInr(x.revenue) },
                  { key: 'd', label: 'Discount given', align: 'right', render: (x) => formatInr(x.discount) },
                  { key: 'a', label: 'Avg. order', align: 'right', render: (x) => formatInr(x.orders ? x.revenue / x.orders : 0) },
                ]}
              />
            </Card>
          </>
        )}

        <Card title="Monthly cohort retention" description="Of customers who first bought in a month, the share who ordered again in each following month. Not affected by the range picker." pad={false}>
          <CohortTable rows={cohorts} avg={avg} />
        </Card>

        <Grid cols={3}>
          <Card title="Time between orders" description="Repeat customers, by their average gap (all time)">
            <BarList items={timing.map((t) => ({ label: t.label, value: t.customers }))} format={(v) => `${formatCount(v)}`} empty="No repeat customers yet." />
          </Card>
          <Card title="Top cities">
            <BarList items={cities.map((x) => ({ label: x.key, value: x.revenue, hint: `${formatCount(x.orders)}` }))} format={formatInr} empty="No shipping cities on these orders." />
          </Card>
          <Card title="Top pincodes">
            <BarList items={pins.map((x) => ({ label: <span className="font-mono">{x.key}</span>, value: x.revenue, hint: `${formatCount(x.orders)}` }))} format={formatInr} empty="No pincodes on these orders." />
          </Card>
        </Grid>
      </div>
    </div>
  );
}

function RangeBar({ r, sp }: { r: ReturnType<typeof resolveRange>; sp: SP }) {
  const today = dayKey(new Date(), 'Asia/Kolkata');
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <LinkTabs active={r.key} items={[...RANGE_OPTIONS.map((o) => ({ id: o.key, label: o.label, href: `/app/analytics?range=${o.key}` })), { id: 'custom', label: r.key === 'custom' ? r.label : 'Custom', href: `/app/analytics?range=custom&from=${sp.from ?? ''}&to=${sp.to ?? ''}` }]} />
      <form method="get" action="/app/analytics" className="flex items-center gap-2 text-[12.5px] text-ink-3">
        <input type="hidden" name="range" value="custom" />
        <input type="date" name="from" defaultValue={sp.from} max={today} required aria-label="From" className="h-8 rounded-lg bg-surface px-2 text-ink ring-1 ring-line-strong" />
        <span>to</span>
        <input type="date" name="to" defaultValue={sp.to} max={today} required aria-label="To" className="h-8 rounded-lg bg-surface px-2 text-ink ring-1 ring-line-strong" />
        <button className="h-8 rounded-lg bg-surface px-3 font-medium text-ink ring-1 ring-line-strong hover:bg-surface-2">Apply</button>
      </form>
    </div>
  );
}

function CohortTable({ rows, avg }: { rows: Awaited<ReturnType<typeof cohortRetention>>; avg: Array<number | null> }) {
  if (!rows.some((r) => r.size)) return <p className="px-5 py-10 text-center text-[13px] text-ink-3">No first-time customers in the last 12 months yet.</p>;
  const heat = (v: number) => `color-mix(in oklab, var(--brand) ${Math.min(100, Math.round(v * 100 * 2.2))}%, transparent)`;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className="border-b border-line bg-surface-2/50 text-left">
            <th className="px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">Cohort</th>
            <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">Customers</th>
            {avg.slice(1).map((_, i) => <th key={i} className="px-2 py-2.5 text-center text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">M{i + 1}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.cohort} className="border-b border-line last:border-0">
              <td className="whitespace-nowrap px-5 py-1.5 font-medium">{r.label}</td>
              <td className="num px-3 py-1.5 text-right">{formatCount(r.size)}</td>
              {r.cells.slice(1).map((v, i) => (
                <td key={i} className="px-1 py-1">
                  {v == null ? <span className="block h-7" /> : (
                    <span title={`${formatCount(r.counts[i + 1] ?? 0)} of ${formatCount(r.size)}`} className={cx('num grid h-7 place-items-center rounded-md', v >= 0.25 ? 'text-brand-fg' : 'text-ink-2')} style={{ background: r.size ? heat(v) : undefined }}>
                      {r.size ? `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%` : '–'}
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
          <tr className="bg-surface-2/50">
            <td className="px-5 py-2 font-semibold">Average</td>
            <td />
            {avg.slice(1).map((v, i) => <td key={i} className="num px-2 py-2 text-center font-semibold">{v == null ? '–' : `${(v * 100).toFixed(1)}%`}</td>)}
          </tr>
        </tbody>
      </table>
      <p className="px-5 py-2.5 text-[11.5px] text-ink-3">Generated {fmtDay(dayKey(new Date(), 'Asia/Kolkata'))}. Blank cells are months that haven’t happened yet.</p>
    </div>
  );
}
