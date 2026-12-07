import { notFound } from 'next/navigation';
import mongoose from 'mongoose';
import { ExternalLink, ImageOff } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import Competitor, { type CompetitorProduct } from '@/models/Competitor';
import CompetitorEvent from '@/models/CompetitorEvent';
import Product from '@/models/Product';
import { adLibraryUrl } from '@/lib/competitors/diff';
import { positionCatalog, type Positioning } from '@/lib/competitors/match';
import { formatCount, formatInr } from '@/lib/format';
import { Badge, Button, Card, DataTable, LinkTabs, Notice, PageHeader, Pager, StatGrid, type Column } from '@/components/ui/kit';
import { Hl } from '@/components/ui/story';
import { ActionButton } from '@/components/ui/forms';
import { EditCompetitor } from '../CompetitorForms';
import { EventList, type EventView } from '../EventList';
import { AdsSection, asAdsTab } from '../AdsSection';
import { checkNow, removeCompetitor } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Competitor' };

const PAGE_SIZE = 50;
type View = 'all' | 'sale' | 'oos' | 'new';

export default async function CompetitorPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string; q?: string; page?: string; ads?: string }>;
}) {
  const ctx = await requireWorkspace();
  const { id } = await params;
  const sp = await searchParams;
  if (!mongoose.isValidObjectId(id)) notFound();
  const c = await Competitor.findOne({ _id: id, workspaceId: ctx.ws }).lean();
  if (!c) notFound();
  const editable = canEdit(ctx.role);

  const [ours, events] = await Promise.all([
    Product.find({ workspaceId: ctx.ws, status: { $ne: 'archived' } }).select('productId title productType price').limit(300).lean(),
    CompetitorEvent.find({ workspaceId: ctx.ws, competitorId: c._id }).sort({ at: -1 }).limit(15).lean(),
  ]);

  const view: View = (['sale', 'oos', 'new'] as const).includes(sp.view as 'sale') ? (sp.view as View) : 'all';
  const q = (sp.q ?? '').trim().toLowerCase();
  const page = Math.max(1, Number(sp.page) || 1);
  const monthAgo = Date.now() - 30 * 86_400_000;
  const products = c.products as CompetitorProduct[];
  const filtered = products
    .filter((p) => view === 'all' || (view === 'sale' ? p.compareAt != null : view === 'oos' ? !p.available : p.createdAt && Date.parse(p.createdAt) >= monthAgo))
    .filter((p) => !q || p.title.toLowerCase().includes(q) || p.productType?.toLowerCase().includes(q))
    .sort((a, b) => (view === 'new' ? (b.createdAt ?? '').localeCompare(a.createdAt ?? '') : a.title.localeCompare(b.title)));
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const counts = {
    all: products.length,
    sale: products.filter((p) => p.compareAt != null).length,
    oos: products.filter((p) => !p.available).length,
    new: products.filter((p) => p.createdAt && Date.parse(p.createdAt) >= monthAgo).length,
  };

  const positioning = positionCatalog(
    ours.map((o) => ({ id: o.productId, title: o.title, productType: o.productType, price: o.price })),
    products.map((p) => ({ id: p.id, title: p.title, productType: p.productType, minPrice: p.minPrice, compareAt: p.compareAt, available: p.available, handle: p.handle })),
  ).filter((p) => p.matches.length > 0).sort((a, b) => Math.abs(b.gap ?? 0) - Math.abs(a.gap ?? 0));
  const pricier = positioning.filter((p) => (p.gap ?? 0) > 0.1).length;
  const cheaper = positioning.filter((p) => (p.gap ?? 0) < -0.1).length;

  const eventViews: EventView[] = events.map((e) => ({
    id: String(e._id), kind: e.kind, title: e.title, image: e.image, before: e.before, after: e.after, change: e.change, handle: e.handle,
    at: new Date(e.at).toISOString(), competitorId: id, competitorName: c.name, domain: c.domain,
  }));

  const href = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ view: view === 'all' ? undefined : view, q: q || undefined, ...over })) if (v) p.set(k, v);
    const s = p.toString();
    return `/app/competitors/${id}${s ? `?${s}` : ''}`;
  };

  const catalogCols: Column<CompetitorProduct>[] = [
    {
      key: 'p', label: 'Product', render: (p) => (
        <div className="flex min-w-0 max-w-[420px] items-center gap-3">
          {p.image
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={p.image} alt="" loading="lazy" className="size-9 shrink-0 rounded-md object-cover ring-1 ring-line" />
            : <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-2 text-ink-4 ring-1 ring-line"><ImageOff className="size-4" /></span>}
          <div className="min-w-0">
            <a href={`https://${c.domain}/products/${p.handle}`} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">{p.title}</a>
            <p className="truncate text-[12px] text-ink-3">{p.productType || 'No type'}</p>
          </div>
        </div>
      ),
    },
    { key: 'price', label: 'Price', align: 'right', render: (p) => p.minPrice === p.maxPrice ? formatInr(p.minPrice) : `${formatInr(p.minPrice)}–${formatInr(p.maxPrice)}` },
    { key: 'cmp', label: 'Was', align: 'right', render: (p) => p.compareAt ? <span className="text-ink-3 line-through">{formatInr(p.compareAt)}</span> : <span className="text-ink-4">—</span> },
    { key: 'sale', label: 'Sale', render: (p) => p.compareAt ? <Badge tone="warning">−{Math.round(((p.compareAt - p.minPrice) / p.compareAt) * 100)}%</Badge> : null },
    { key: 'stock', label: 'Stock', render: (p) => p.available ? <Badge tone="success" dot>In stock</Badge> : <Badge tone="danger" dot>Sold out</Badge> },
  ];

  const posCols: Column<Positioning>[] = [
    { key: 'ours', label: 'Your product', render: (p) => <div className="max-w-[280px]"><p className="truncate font-medium">{p.ours.title}</p><p className="text-[12px] text-ink-3">{p.matches[0]?.by === 'type' ? `Matched by type · ${p.ours.productType}` : 'Matched by title'}</p></div> },
    { key: 'price', label: 'Your price', align: 'right', render: (p) => formatInr(p.ours.price) },
    { key: 'theirs', label: `${c.name} median`, align: 'right', render: (p) => p.theirMedian == null ? '—' : formatInr(p.theirMedian) },
    { key: 'gap', label: 'Gap', align: 'right', render: (p) => p.gap == null ? '—' : <span className={p.gap > 0.1 ? 'font-semibold text-warning-text' : p.gap < -0.1 ? 'font-semibold text-success-text' : ''}>{p.gap > 0 ? '+' : '−'}{Math.abs(Math.round(p.gap * 100))}%</span> },
    { key: 'closest', label: 'Closest match', render: (p) => <span className="block max-w-[260px] truncate text-ink-2">{p.matches[0]?.title} · {formatInr(p.matches[0]?.minPrice ?? 0)}</span> },
  ];

  const s = c.stats;
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        icon={G.Radar}
        eyebrow={<a href="/app/competitors" className="hover:text-ink">Competitors</a>}
        title={c.name}
        description={
          s?.products
            ? <><a href={`https://${c.domain}`} target="_blank" rel="noreferrer" className="hover:underline">{c.domain}</a> sells <Hl>{formatCount(s.products)}{c.truncated ? '+' : ''}</Hl> products at a median of <Hl>{formatInr(s.medianPrice)}</Hl>, with <Hl tone={s.onSaleShare > 0.3 ? 'bad' : 'neutral'}>{Math.round(s.onSaleShare * 100)}%</Hl> on sale.</>
            : <>{c.domain}. The first catalogue snapshot has not finished yet.</>
        }
        actions={
          <>
            {!c.metaPageId && <Button href={adLibraryUrl(c.metaPage || c.name)} external icon={ExternalLink}>Their ads in the Ad Library</Button>}
            {editable && <EditCompetitor id={id} name={c.name} metaPage={c.metaPage} />}
            {editable && <ActionButton action={checkNow.bind(null, id)} size="md">Check now</ActionButton>}
            {editable && <ActionButton action={removeCompetitor.bind(null, id)} size="md" variant="danger" confirm={`Stop tracking ${c.name}?`}>Remove</ActionButton>}
          </>
        }
      />

      {c.status === 'error' && <Notice tone="danger" title="The last check failed">{c.lastError} We retry automatically with a growing delay.</Notice>}
      {c.truncated && <Notice tone="neutral">This catalogue is larger than 5,000 products; we track the first 5,000 the store lists.</Notice>}

      {s?.products ? (
        <StatGrid items={[
          { label: 'Products', value: `${formatCount(s.products)}${c.truncated ? '+' : ''}`, hint: `${counts.new} added in 30 days` },
          { label: 'Average price', value: formatInr(s.avgPrice), hint: `Median ${formatInr(s.medianPrice)}` },
          { label: 'On sale', value: `${Math.round(s.onSaleShare * 100)}%`, hint: s.avgDiscount ? `Average ${Math.round(s.avgDiscount * 100)}% off` : undefined },
          { label: 'In stock', value: `${Math.round(s.inStockShare * 100)}%`, hint: `${counts.oos} sold out` },
        ]} />
      ) : null}

      <AdsSection
        c={c}
        ws={ctx.ws}
        workspaceId={ctx.workspaceId}
        tab={asAdsTab(sp.ads)}
        hrefFor={(t) => `/app/competitors/${id}${t === 'winners' ? '' : `?ads=${t}`}#ads`}
        editable={editable}
      />

      <Card
        title="Price positioning"
        description={ours.length ? (positioning.length ? `${positioning.length} of your products have a comparable product here. You are pricier on ${pricier}, cheaper on ${cheaper}.` : 'None of your products matched theirs by type or title.') : undefined}
        pad={false}
      >
        {ours.length
          ? <DataTable columns={posCols} rows={positioning.slice(0, 40)} rowKey={(p) => p.ours.id} empty="No comparable products. Matching uses Shopify product type, then title words." />
          : <p className="px-5 py-8 text-center text-[13px] text-ink-3">Your catalogue hasn&apos;t synced from Shopify yet, so there is nothing to compare. <a href="/app/settings?tab=store" className="font-medium text-brand">Check the store sync</a>.</p>}
      </Card>

      <Card title="Catalogue" pad={false}>
        <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-3">
          <LinkTabs active={view} items={[
            { id: 'all', label: 'All', count: counts.all, href: href({ view: undefined, page: undefined }) },
            { id: 'sale', label: 'On sale', count: counts.sale, href: href({ view: 'sale', page: undefined }) },
            { id: 'oos', label: 'Sold out', count: counts.oos, href: href({ view: 'oos', page: undefined }) },
            { id: 'new', label: 'New in 30 days', count: counts.new, href: href({ view: 'new', page: undefined }) },
          ]} />
          <form action={`/app/competitors/${id}`} className="pb-2">
            {view !== 'all' && <input type="hidden" name="view" value={view} />}
            <input name="q" defaultValue={q} placeholder="Search products" className="h-8 w-56 rounded-lg bg-surface px-3 text-[13px] ring-1 ring-line-strong outline-none focus:ring-2 focus:ring-brand" />
          </form>
        </div>
        <DataTable columns={catalogCols} rows={rows} rowKey={(p) => p.id} empty={products.length ? 'No products match.' : 'No snapshot yet.'} />
        <Pager page={page} pageSize={PAGE_SIZE} total={filtered.length} hrefFor={(p) => href({ page: String(p) })} />
      </Card>

      <Card title="Recent changes" pad={false}>
        {eventViews.length
          ? <EventList events={eventViews} showCompetitor={false} canCounter={editable} />
          : <p className="px-5 py-8 text-center text-[13px] text-ink-3">No changes since tracking started.</p>}
      </Card>
    </div>
  );
}
