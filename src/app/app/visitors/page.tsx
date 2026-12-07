import { Monitor } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { BRAND } from '@/lib/brand';
import { requireWorkspace } from '@/lib/auth/guard';
import Store from '@/models/Store';
import { hasAnyEvents, loadVisitors, type VisitorsReport } from '@/lib/visitors/report';
import { buildPixelSnippet } from '@/lib/visitors/snippet';
import { formatCount, formatInr } from '@/lib/format';
import { BarList, Button, Card, DataTable, EmptyState, LinkTabs, PageHeader, ShareBar, StatGrid, Status, type Column } from '@/components/ui/kit';
import { Details, DropFunnel, Hl } from '@/components/ui/story';
import { CopyField } from '@/components/ui/forms';

export const metadata = { title: 'Visitors' };
export const dynamic = 'force-dynamic';

const RANGES = [1, 7, 30] as const;
const EVENT_LABEL: Record<string, string> = {
  page_view: 'Viewed a page', product_view: 'Viewed a product', add_to_cart: 'Added to cart', search: 'Searched',
  checkout_started: 'Started checkout', checkout_step: 'Gave contact details', order_placed: 'Placed an order',
  collection_view: 'Viewed a collection', remove_from_cart: 'Removed from cart', payment_failed: 'Payment failed',
};
const share = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

function endpoint() {
  return `${(process.env.APP_URL ?? 'http://localhost:3100').replace(/\/$/, '')}/api/collect`;
}

function SetupSteps({ stores }: { stores: Array<{ shop: string; name?: string; pixelToken: string }> }) {
  return (
    <div className="flex flex-col gap-5">
      <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-ink-2 [&_b]:font-semibold [&_b]:text-ink">
        <li>In Shopify Admin, open <b>Settings → Customer events</b> and click <b>Add custom pixel</b>. Name it “{BRAND.name}”.</li>
        <li>Under <b>Customer privacy</b>, choose <b>Not required</b> for analytics if you are comfortable, or leave Shopify’s default to respect consent.</li>
        <li>Delete the sample code, paste the code below, click <b>Save</b>, then <b>Connect</b>.</li>
        <li>Open your store in a new tab and browse a product. Events show up here within a minute.</li>
      </ol>
      {stores.map((s) => (
        <CopyField key={s.shop} label={stores.length > 1 ? `Pixel code for ${s.name ?? s.shop}` : 'Pixel code'} value={buildPixelSnippet(endpoint(), s.pixelToken)} multiline />
      ))}
      <p className="text-[12px] text-ink-3">The key in this code only lets a browser send events to your workspace; it can’t read anything. Email and phone from checkout are used only to recognise returning visitors and are never shown here.</p>
    </div>
  );
}

export default async function VisitorsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const ctx = await requireWorkspace();
  const sp = await searchParams;
  const days = (RANGES as readonly number[]).includes(Number(sp.days)) ? Number(sp.days) : 7;
  const stores = await Store.find({ workspaceId: ctx.ws, uninstalledAt: { $exists: false } }).select('shop name pixelToken').lean();

  if (!stores.length) {
    return (
      <div>
        <PageHeader icon={G.Visitors} title="Visitors" description="Who is browsing your store right now, what they look at, and where they drop off." />
        <div className="rounded-xl bg-surface shadow-card ring-1 ring-line">
          <EmptyState icon={G.Visitors} title="Connect your Shopify store first" body="The visitor pixel is tied to your store. Connect Shopify, then add the pixel in two minutes." action={<Button variant="primary" href="/app/settings?tab=store">Connect Shopify</Button>} />
        </div>
      </div>
    );
  }
  const storeList = stores.map((s) => ({ shop: s.shop, name: s.name, pixelToken: s.pixelToken }));

  if (!(await hasAnyEvents(ctx.workspaceId))) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader icon={G.Visitors} title="Visitors" description={`Who is browsing your store right now, what they look at, and where they drop off. Add the ${BRAND.name} pixel to Shopify to start.`} />
        <Card title={`Add the ${BRAND.name} pixel to Shopify`} description="Two minutes, no theme edits. Shopify runs it in a sandbox, so it can’t slow your store down.">
          <SetupSteps stores={storeList} />
        </Card>
      </div>
    );
  }

  const r: VisitorsReport = await loadVisitors(ctx.workspaceId, days);
  const f = r.funnel;
  const conv = f.sessions ? f.orders / f.sessions : 0;

  const recentCols: Column<VisitorsReport['recent'][number]>[] = [
    { key: 'when', label: 'Time', width: '90px', render: (e) => <span className="num text-ink-3">{time(e.ts)}</span> },
    {
      key: 'what', label: 'What', render: (e) => (
        <div className="min-w-0 max-w-[460px]">
          <p className="truncate">{EVENT_LABEL[e.type] ?? e.type}{e.title && <span className="font-medium">: {e.title}</span>}{e.query && <span className="font-medium">: “{e.query}”</span>}{e.total != null && e.type === 'order_placed' && <span className="num font-medium text-success-text"> · {formatInr(e.total)}</span>}</p>
          {e.path && !e.title && <p className="truncate font-mono text-[11.5px] text-ink-3">{e.path}</p>}
        </div>
      ),
    },
    { key: 'src', label: 'Source', render: (e) => <span className="text-ink-2">{e.source ?? 'direct'}</span> },
    { key: 'device', label: 'Device', render: (e) => <span className="capitalize text-ink-2">{e.device ?? '—'}</span> },
    { key: 'who', label: 'Visitor', render: (e) => e.identified ? <Status tone="success">Known customer</Status> : <Status tone="neutral">Anonymous</Status> },
  ];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        icon={G.Visitors}
        title="Visitors"
        description={
          <>
            <Hl tone={r.activeNow ? 'good' : 'neutral'}>{formatCount(r.activeNow)}</Hl> {r.activeNow === 1 ? 'person is' : 'people are'} on your store right now.
            {' '}In the last {days === 1 ? '24 hours' : `${days} days`}, {formatCount(f.sessions)} sessions turned into <Hl tone="good">{formatCount(f.orders)}</Hl> tracked orders ({(conv * 100).toFixed(1)}%).
          </>
        }
        actions={<Status tone={r.activeNow ? 'success' : 'neutral'} live={r.activeNow > 0}>Live</Status>}
      >
        <LinkTabs active={String(days)} items={RANGES.map((d) => ({ id: String(d), label: d === 1 ? 'Last 24 hours' : `Last ${d} days`, href: `/app/visitors?days=${d}` }))} />
      </PageHeader>

      <StatGrid items={[
        { label: 'Active in the last 30 minutes', value: formatCount(r.activeNow) },
        { label: 'Sessions', value: formatCount(f.sessions), hint: `${formatCount(r.visitors)} unique visitors` },
        { label: 'Session conversion', value: f.sessions ? `${(conv * 100).toFixed(2)}%` : '—', hint: `${formatCount(r.shopifyOrders)} Shopify orders, all channels` },
        { label: 'Identified visitors', value: share(r.identified, r.visitors), hint: `${formatCount(r.identified)} gave an email or phone at checkout` },
      ]} />

      <Card title="Where shoppers drop off" description="Sessions that reached each step">
        {f.sessions ? (
          <DropFunnel steps={[
            { label: 'Sessions', value: f.sessions },
            { label: 'Viewed a product', value: f.productViews, lostBecause: 'left from a home or collection page' },
            { label: 'Added to cart', value: f.addToCart, lostBecause: 'browsed but didn’t add' },
            { label: 'Started checkout', value: f.checkout, lostBecause: 'abandoned the cart' },
            { label: 'Ordered', value: f.orders, lostBecause: 'abandoned checkout' },
          ]} />
        ) : <p className="py-6 text-center text-[13px] text-ink-3">No sessions in this range.</p>}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Products: viewed vs carted" description="Low add-to-cart on a well-viewed product points at price, photos or reviews" pad={false}>
          <DataTable
            columns={[
              { key: 't', label: 'Product', render: (p) => <span className="block max-w-[280px] truncate font-medium">{p.title}</span> },
              { key: 'v', label: 'Views', align: 'right', render: (p) => formatCount(p.views) },
              { key: 'c', label: 'Carts', align: 'right', render: (p) => formatCount(p.carts) },
              { key: 'r', label: 'Cart rate', align: 'right', render: (p) => <span className={p.views >= 20 && p.carts / p.views < 0.03 ? 'font-semibold text-danger' : undefined}>{share(p.carts, p.views)}</span> },
            ]}
            rows={r.products}
            rowKey={(p) => p.id}
            empty="No product views in this range."
          />
        </Card>
        <Card title="Traffic sources" description="By session: utm_source, else the referring site">
          <BarList items={r.sources.map((s) => ({ label: s.source, value: s.sessions, hint: share(s.sessions, f.sessions) }))} format={formatCount} empty="No sessions in this range." />
          {r.campaigns.length > 0 && (
            <div className="mt-5 border-t border-line pt-4">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">Top UTM campaigns</p>
              <ul className="flex flex-col gap-1.5 text-[13px]">
                {r.campaigns.map((c) => (
                  <li key={`${c.source}|${c.campaign}`} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">{c.campaign} <span className="text-ink-3">· {c.source || 'no source'}</span></span>
                    <span className="num shrink-0 font-medium">{formatCount(c.sessions)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Devices" action={<Monitor className="size-4 text-ink-3" />}>
          <ShareBar parts={[
            { label: 'Mobile', value: r.devices.mobile, color: 'var(--brand)' },
            { label: 'Desktop', value: r.devices.desktop, color: 'var(--trust)' },
            { label: 'Tablet', value: r.devices.tablet, color: 'var(--warning)' },
            ...(r.devices.unknown ? [{ label: 'Unknown', value: r.devices.unknown, color: 'var(--text-4)' }] : []),
          ]} />
        </Card>
        <Card title="Known vs anonymous" action={<G.Bag className="size-4 text-ink-3" />}>
          <ShareBar parts={[
            { label: 'Known customers', value: r.identified, color: 'var(--success)' },
            { label: 'Anonymous', value: Math.max(0, r.visitors - r.identified), color: 'var(--text-4)' },
          ]} />
          <p className="mt-3 text-[12.5px] text-ink-3">A visitor becomes known when they enter an email or phone at checkout; their earlier browsing is linked to them.</p>
        </Card>
      </div>

      <Card title="Live activity" description={`Latest events · ${formatCount(r.totalEvents)} in this range`} pad={false}>
        <DataTable columns={recentCols} rows={r.recent} rowKey={(e) => e.id} empty="No events yet." />
      </Card>

      <Details summary="Pixel setup" hint="The code installed in Shopify → Settings → Customer events">
        <div className="p-6"><SetupSteps stores={storeList} /></div>
      </Details>
    </div>
  );
}
