import { BRAND } from '@/lib/brand';
import { BrandMark } from '@/components/brand/IntegrationLogo';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { RANGE_OPTIONS, axisLabels, resolveRange } from '@/lib/analytics/range';
import { weekly } from '@/lib/analytics/csv';
import {
  repeatRtoCustomers, returnSeries, returnTotals, returnsByCity, returnsByPayment, returnsByPincode, returnsByProduct, returnsByProvider, type ReturnSlice,
} from '@/lib/analytics/returns';
import { formatCount, formatInr, maskPhone } from '@/lib/format';
import { Bars, Button, Card, DataTable, EmptyState, Grid, LinkTabs, PageHeader, StatGrid, cx, type Column } from '@/components/ui/kit';
import { Hl } from '@/components/ui/story';

export const metadata = { title: 'Returns' };
export const dynamic = 'force-dynamic';

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(n / d < 0.1 ? 1 : 0)}%` : '–');
const PROVIDER_LABEL: Record<string, string> = { shopify: 'Shopify checkout', gokwik: 'GoKwik', hosted: `${BRAND.name} checkout` };
const PAY_LABEL: Record<string, string> = { cod: 'Cash on delivery', prepaid: 'Prepaid', unknown: 'Unknown' };

function sliceCols(label: string, fmt: (k: string) => React.ReactNode = (k) => k || '—'): Column<ReturnSlice>[] {
  return [
    { key: 'k', label, render: (r) => fmt(r.key) },
    { key: 'o', label: 'Orders', align: 'right', render: (r) => formatCount(r.orders) },
    { key: 'r', label: 'RTO rate', align: 'right', render: (r) => <span className={cx(r.orders >= 5 && r.rto / r.orders >= 0.25 && 'font-semibold text-danger')}>{pct(r.rto, r.orders)}</span> },
    { key: 'f', label: 'Refund rate', align: 'right', render: (r) => pct(r.refunded, r.orders) },
  ];
}

export default async function ReturnsPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const ctx = await requireWorkspace();
  const sp = await searchParams;
  const settings = await getSettings(ctx.workspaceId);
  const tz = settings.timezone || 'Asia/Kolkata';
  const r = resolveRange({ range: sp.range ?? '90d' }, tz);
  const blocked = new Set(settings.cod.blockedPincodes ?? []);

  const [totals, series, byPay, byProvider, byPin, byCity, byProduct, repeat] = await Promise.all([
    returnTotals(ctx.workspaceId, r.start, r.end),
    returnSeries(ctx.workspaceId, r.start, r.end, tz),
    returnsByPayment(ctx.workspaceId, r.start, r.end),
    returnsByProvider(ctx.workspaceId, r.start, r.end),
    returnsByPincode(ctx.workspaceId, r.start, r.end),
    returnsByCity(ctx.workspaceId, r.start, r.end),
    returnsByProduct(ctx.workspaceId, r.start, r.end),
    repeatRtoCustomers(ctx.workspaceId),
  ]);
  const rtoCost = totals.rto * settings.cod.rtoCost;
  const weeks = weekly(series, (d) => [d.orders, d.rto, d.refunded]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        icon={G.Returns}
        title="Returns"
        description={totals.orders
          ? <>In the {r.label.toLowerCase()}, <Hl tone={totals.rto ? 'bad' : 'good'}>{formatCount(totals.rto)} orders came back</Hl> undelivered (RTO) and <Hl>{formatCount(totals.refunded)}</Hl> were refunded. RTO cost you about <Hl tone="bad">{formatInr(rtoCost)}</Hl> at ₹{settings.cod.rtoCost} each.</>
          : <>Refunds and returns to origin, by product, place, payment and checkout.</>}
        actions={<Button variant="primary" icon={G.Cod} href="/app/cod">Act in COD & RTO</Button>}
      >
        <LinkTabs active={r.key} items={RANGE_OPTIONS.map((o) => ({ id: o.key, label: o.label, href: `/app/returns?range=${o.key}` }))} />
      </PageHeader>

      {totals.orders === 0 ? (
        <Card><EmptyState icon={G.Returns} title="No orders in this range" body="Returns are read from your Shopify orders. RTO needs Shiprocket connected or an RTO tag on orders." action={<Button href="/app/integrations">Connect Shiprocket</Button>} /></Card>
      ) : (
        <>
          <StatGrid items={[
            { label: 'RTO rate', value: pct(totals.rto, totals.orders), tone: totals.rto / totals.orders >= 0.15 ? 'bad' : undefined, hint: `${formatCount(totals.rto)} of ${formatCount(totals.orders)} orders` },
            { label: 'COD RTO rate', value: pct(totals.codRto, totals.cod), hint: `${formatCount(totals.cod)} COD orders` },
            { label: 'Refund rate', value: pct(totals.refunded, totals.orders), hint: `${formatInr(totals.refundValue)} refunded` },
            { label: 'Estimated RTO cost', value: formatInr(rtoCost), hint: `₹${settings.cod.rtoCost} per RTO · change in Settings` },
          ]} />
          {totals.rto === 0 && <p className="text-[12.5px] text-ink-3">No RTOs recorded. RTO is marked by Shiprocket tracking or an RTO tag on the Shopify order. Connect Shiprocket in Integrations if RTOs are missing.</p>}

          <Grid cols={2}>
            <Card title="RTOs by week">
              <Bars data={weeks.map((w) => w.values[1]!)} labels={axisLabels(weeks.map((w) => w.day), 5)} format={(v) => `${formatCount(v)} RTO`} highlightLast />
            </Card>
            <Card title="Refunds by week">
              <Bars data={weeks.map((w) => w.values[2]!)} labels={axisLabels(weeks.map((w) => w.day), 5)} format={(v) => `${formatCount(v)} refunded`} highlightLast />
            </Card>
          </Grid>

          <Grid cols={2}>
            <Card title="By payment method" pad={false}><DataTable rows={byPay} rowKey={(x) => x.key} columns={sliceCols('Payment', (k) => PAY_LABEL[k] ?? k)} /></Card>
            <Card title="By checkout" pad={false}><DataTable rows={byProvider} rowKey={(x) => x.key} columns={sliceCols('Checkout', (k) => <BrandMark id={k} label={PROVIDER_LABEL[k] ?? k} />)} /></Card>
          </Grid>

          <Card title="Products with the most returns" description="Orders containing the product (3+ orders)" pad={false}>
            <DataTable
              rows={byProduct}
              rowKey={(x) => x.key}
              empty="No line items on these orders."
              columns={[
                { key: 't', label: 'Product', render: (x) => <span className="line-clamp-1">{x.title}</span> },
                { key: 'o', label: 'Orders', align: 'right', render: (x) => formatCount(x.orders) },
                { key: 'r', label: 'RTO', align: 'right', render: (x) => `${formatCount(x.rto)} · ${pct(x.rto, x.orders)}` },
                { key: 'f', label: 'Refunded', align: 'right', render: (x) => `${formatCount(x.refunded)} · ${pct(x.refunded, x.orders)}` },
              ]}
            />
          </Card>

          <Grid cols={2}>
            <Card title="Pincodes with the most RTO" description="3+ orders in range" pad={false}>
              <DataTable rows={byPin} rowKey={(x) => x.key} empty="Not enough orders per pincode yet." columns={[
                ...sliceCols('Pincode', (k) => <span className="font-mono">{k}</span>),
                { key: 'b', label: '', align: 'right', render: (x) => blocked.has(x.key) ? <span className="text-[12px] text-ink-3">COD blocked</span> : null },
              ]} />
            </Card>
            <Card title="Cities with the most RTO" description="3+ orders in range" pad={false}>
              <DataTable rows={byCity} rowKey={(x) => x.key} empty="Not enough orders per city yet." columns={sliceCols('City')} />
            </Card>
          </Grid>
        </>
      )}

      <Card title="Customers with repeat RTOs" description={`${formatCount(repeat.count)} customers have refused two or more deliveries (all time)`} pad={false}>
        <DataTable
          rows={repeat.rows}
          rowKey={(c) => String(c._id)}
          href={(c) => `/app/customers/${c._id}`}
          empty="No customer has more than one RTO."
          columns={[
            { key: 'n', label: 'Customer', render: (c) => <div><p className="font-medium">{c.name || 'Unnamed'}</p><p className="text-[12px] text-ink-3">{maskPhone(c.phone)}</p></div> },
            { key: 'r', label: 'RTOs', align: 'right', render: (c) => <span className="font-semibold text-danger">{c.stats.rtoOrders}</span> },
            { key: 'o', label: 'Orders', align: 'right', render: (c) => formatCount(c.stats.ordersCount) },
            { key: 'c', label: 'COD orders', align: 'right', render: (c) => formatCount(c.stats.codOrders) },
            { key: 'x', label: 'RTO cost', align: 'right', render: (c) => formatInr(c.stats.rtoOrders * settings.cod.rtoCost) },
          ]}
        />
      </Card>
    </div>
  );
}
