import { ImageOff, RefreshCw } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { BRAND } from '@/lib/brand';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import { getMetaState, loadAdsReport, type AdRow, type CampaignRow, type UtmRow } from '@/lib/ads/report';
import { formatCount, formatInr } from '@/lib/format';
import { Badge, BarList, Button, Card, DataTable, EmptyState, LinkTabs, Notice, PageHeader, Sparkline, StatGrid, type Column } from '@/components/ui/kit';
import { Hl, Term } from '@/components/ui/story';
import { ActionButton } from '@/components/ui/forms';
import { SpendChart } from './SpendChart';
import { syncNow } from './actions';

export const metadata = { title: 'Ads' };
export const dynamic = 'force-dynamic';

const RANGES = [7, 14, 30] as const;
const x = (v: number | null, digits = 2) => (v == null ? '—' : `${v.toFixed(digits)}×`);
const inr = (v: number | null) => (v == null ? '—' : formatInr(v));
const pct = (v: number | null, digits = 2) => (v == null ? '—' : `${(v * 100).toFixed(digits)}%`);
const ago = (iso?: string) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { dateStyle: 'medium' });
};

function roasTone(v: number | null): string {
  if (v == null) return 'text-ink-3';
  if (v >= 3) return 'font-semibold text-success-text';
  if (v < 1.5) return 'font-semibold text-danger';
  return 'font-semibold';
}

function studioHref(ad: AdRow) {
  const q = new URLSearchParams({ from: `ad:${ad.id}`, angle: 'benefit', channel: 'meta_ad' });
  return `/app/studio?${q.toString()}`;
}

export default async function AdsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const ctx = await requireWorkspace();
  const sp = await searchParams;
  const days = (RANGES as readonly number[]).includes(Number(sp.days)) ? Number(sp.days) : 14;
  const meta = await getMetaState(ctx.workspaceId);
  const editable = canEdit(ctx.role);

  if (meta.status === 'not_connected') {
    return (
      <div>
        <PageHeader icon={G.Ads} title="Ads" description="Spend, ROAS and creative fatigue from Meta, checked against the orders Shopify actually took." />
        <div className="rounded-xl bg-surface shadow-card ring-1 ring-line">
          <EmptyState
            icon={G.Ads}
            title="Connect your Meta ad account"
            body={`Paste a system-user token with ads_read and your ad account ID. ${BRAND.name} pulls ad-level numbers every hour and puts them next to your real Shopify revenue.`}
            action={<Button variant="primary" href="/app/integrations">Connect Meta Ads</Button>}
          />
        </div>
      </div>
    );
  }

  const syncButton = editable && meta.status !== 'error'
    ? <ActionButton action={syncNow} variant="secondary" size="md"><RefreshCw className="size-3.5" />Sync now</ActionButton>
    : null;
  const errorNotice = meta.status === 'error'
    ? <Notice tone="danger" title="Meta stopped accepting the token" action={<Button size="sm" href="/app/integrations">Reconnect</Button>}>{meta.lastError ?? 'Reconnect Meta Ads to resume syncing.'}</Notice>
    : meta.syncError
      ? <Notice tone="warning" title="The last sync failed">{meta.syncError}</Notice>
      : null;

  const report = await loadAdsReport(ctx.workspaceId, days);

  if (!report.hasRows) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader icon={G.Ads} title="Ads" description={<>Connected to <b>{meta.account ?? 'your ad account'}</b>. Last synced {ago(meta.lastSyncAt)}.</>} actions={syncButton} />
        {errorNotice}
        <div className="rounded-xl bg-surface shadow-card ring-1 ring-line">
          <EmptyState
            icon={RefreshCw}
            title={meta.lastSyncAt ? 'No ad activity in the last 30 days' : 'Ready for the first sync'}
            body={meta.lastSyncAt
              ? 'Meta returned no spend for this account in the last 30 days. If you run ads from another account, change the ad account ID in Integrations.'
              : 'The first sync pulls 30 days of ad-level numbers. It runs on its own within the hour, or start it now.'}
            action={syncButton ?? <Button href="/app/integrations">Open Integrations</Button>}
          />
        </div>
      </div>
    );
  }

  const r = report;
  const b = r.blended;
  const overClaim = b.claimShare != null && b.claimShare > 1.05;

  const campaignCols: Column<CampaignRow>[] = [
    { key: 'name', label: 'Campaign', render: (c) => <div className="min-w-0 max-w-[320px]"><p className="truncate font-medium">{c.name}</p><p className="text-[12px] text-ink-3">{c.ads} ad{c.ads === 1 ? '' : 's'}</p></div> },
    { key: 'spend', label: 'Spend', align: 'right', render: (c) => formatInr(c.spend) },
    { key: 'purchases', label: 'Purchases', align: 'right', render: (c) => formatCount(Math.round(c.purchases)) },
    { key: 'rev', label: 'Meta revenue', align: 'right', render: (c) => formatInr(c.purchaseValue) },
    { key: 'roas', label: 'Meta ROAS', align: 'right', render: (c) => <span className={roasTone(c.roas)}>{x(c.roas)}</span> },
    { key: 'utm', label: <Term means="Shopify orders whose utm_campaign matches this campaign's name or ID. Needs UTM parameters on your ads.">Shopify (UTM)</Term>, align: 'right', render: (c) => c.utmRevenue == null ? <span className="text-ink-4">—</span> : <span title={`${c.utmOrders} orders`}>{formatInr(c.utmRevenue)}</span> },
    { key: 'cpa', label: 'CPA', align: 'right', render: (c) => inr(c.cpa) },
    { key: 'ctr', label: 'CTR', align: 'right', render: (c) => pct(c.ctr) },
    { key: 'cpm', label: 'CPM', align: 'right', render: (c) => inr(c.cpm) },
  ];

  const adCols: Column<AdRow>[] = [
    {
      key: 'ad', label: 'Ad', render: (a) => (
        <div className="flex min-w-0 max-w-[360px] items-center gap-3">
          {a.thumbnailUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={a.thumbnailUrl} alt="" className="size-10 shrink-0 rounded-md object-cover ring-1 ring-line" loading="lazy" referrerPolicy="no-referrer" />
            : <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-2 text-ink-4 ring-1 ring-line"><ImageOff className="size-4" /></span>}
          <div className="min-w-0">
            <p className="truncate font-medium">{a.name}</p>
            <p className="truncate text-[12px] text-ink-3">{a.campaignName}</p>
          </div>
        </div>
      ),
    },
    { key: 'spend', label: 'Spend', align: 'right', render: (a) => formatInr(a.spend) },
    { key: 'roas', label: 'Meta ROAS', align: 'right', render: (a) => <span className={roasTone(a.roas)}>{x(a.roas)}</span> },
    { key: 'cpa', label: 'CPA', align: 'right', render: (a) => inr(a.cpa) },
    { key: 'ctr', label: 'CTR', align: 'right', render: (a) => pct(a.ctr) },
    { key: 'freq', label: <Term means="Average times each person saw this ad over the last 30 days (Meta's de-duplicated figure).">Frequency</Term>, align: 'right', render: (a) => <span className={a.frequency != null && a.frequency >= 3 ? 'font-semibold text-warning-text' : undefined}>{a.frequency == null ? '—' : a.frequency.toFixed(1)}</span> },
    { key: 'trend', label: 'CTR trend', render: (a) => <Sparkline data={a.spark} className="h-6 w-20" tone={a.fatigue.fatigued ? 'down' : 'neutral'} /> },
    { key: 'flag', label: '', render: (a) => a.fatigue.fatigued ? <Badge tone="warning">Fatigued</Badge> : null },
  ];

  const utmCols: Column<UtmRow>[] = [
    { key: 'source', label: 'utm_source', render: (u) => u.source || <span className="text-ink-4">(none)</span> },
    { key: 'campaign', label: 'utm_campaign', render: (u) => <span className="block max-w-[320px] truncate">{u.campaign || <span className="text-ink-4">(none)</span>}</span> },
    { key: 'orders', label: 'Orders', align: 'right', render: (u) => formatCount(u.orders) },
    { key: 'revenue', label: 'Revenue', align: 'right', render: (u) => formatInr(u.revenue) },
  ];

  const metaSourceRevenue = r.utm.bySource.filter((s) => ['facebook', 'fb', 'instagram', 'ig', 'meta'].includes(s.source)).reduce((s, v) => s + v.revenue, 0);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        icon={G.Ads}
        title="Ads"
        description={
          <>
            In the last {days} days you spent <Hl>{formatInr(b.spend)}</Hl> on Meta and the store took <Hl tone="good">{formatInr(b.shopifyRevenue)}</Hl>.
            {b.mer != null && <> Every ₹1 of ads came back as <b>₹{b.mer.toFixed(2)}</b> of real orders.</>}
            {overClaim && <> Meta claims <Hl tone="bad">{Math.round(b.claimShare! * 100)}%</Hl> of that revenue for itself.</>}
          </>
        }
        actions={<><span className="text-[12.5px] text-ink-3">Synced {ago(meta.lastSyncAt)}</span>{syncButton}</>}
      >
        <LinkTabs active={String(days)} items={RANGES.map((d) => ({ id: String(d), label: `Last ${d} days`, href: `/app/ads?days=${d}` }))} />
      </PageHeader>

      {errorNotice}

      <div className="flex flex-col gap-3">
        <StatGrid items={[
          { label: 'Ad spend', value: formatInr(r.totals.spend), hint: `${formatCount(r.totals.impressions)} impressions` },
          { label: 'Meta purchases', value: formatCount(Math.round(r.totals.purchases)), hint: `${formatInr(r.totals.purchaseValue)} revenue reported` },
          { label: 'Meta ROAS', value: x(b.metaRoas), hint: 'What Meta says it drove' },
          { label: 'Blended ROAS (MER)', value: x(b.mer), tone: b.mer == null ? undefined : b.mer >= 2 ? 'good' : b.mer < 1 ? 'bad' : undefined, hint: `All Shopify revenue ÷ spend` },
        ]} />
        <StatGrid items={[
          { label: 'Cost per purchase (Meta)', value: inr(r.totals.cpa) },
          { label: 'Cost per order (blended)', value: inr(b.blendedCpa), hint: `${formatCount(r.shopifyOrders)} Shopify orders` },
          { label: 'Link CTR', value: pct(r.totals.ctr) },
          { label: 'CPM', value: inr(r.totals.cpm), hint: 'Cost per 1,000 impressions' },
        ]} />
      </div>

      {overClaim && (
        <Notice tone="warning" title={`Meta reports ${formatInr(b.metaRevenue)} but the store took ${formatInr(b.shopifyRevenue)} in total`}>
          Meta counts view-through and modelled conversions, and COD orders that never deliver. Steer budgets by blended ROAS, and cross-check with UTM-tagged orders below.
        </Notice>
      )}

      <Card title="Spend vs revenue" description="Per day, India time. Shopify revenue is net of cancellations and refunds.">
        <SpendChart dates={r.series.dates} spend={r.series.spend} metaRevenue={r.series.metaRevenue} shopifyRevenue={r.series.shopifyRevenue} />
      </Card>

      <section className="rise rise-2">
        <div className="mb-3 flex items-center gap-2">
          <G.Flame className="size-4 text-warning" />
          <h2 className="text-[16px] font-semibold tracking-[-0.01em]">Creative fatigue</h2>
          <Badge tone={r.fatigued.length ? 'warning' : 'success'}>{r.fatigued.length ? `${r.fatigued.length} tired` : 'All fresh'}</Badge>
        </div>
        {r.fatigued.length === 0 ? (
          <p className="rounded-xl bg-surface px-5 py-4 text-[13px] text-ink-3 shadow-card ring-1 ring-line">
            No ad is both seen 3+ times per person and down 25% in CTR from its first 3 days. Checked {r.ads.length} active ad{r.ads.length === 1 ? '' : 's'}.
          </p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {r.fatigued.map((a) => (
              <div key={a.id} className="flex gap-4 rounded-xl bg-surface p-4 shadow-card ring-1 ring-[color-mix(in_oklab,var(--warning)_40%,var(--border))]">
                {a.thumbnailUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={a.thumbnailUrl} alt="" className="size-20 shrink-0 rounded-lg object-cover ring-1 ring-line" referrerPolicy="no-referrer" />
                  : <span className="grid size-20 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-4 ring-1 ring-line"><ImageOff className="size-5" /></span>}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold">{a.name}</p>
                  <p className="truncate text-[12px] text-ink-3">{a.campaignName}</p>
                  <p className="mt-2 text-[13px] text-ink-2">
                    CTR <span className="num">{pct(a.fatigue.baselineCtr)}</span> → <span className="num font-semibold text-danger">{pct(a.fatigue.recentCtr)}</span>
                    {' '}(<span className="num">−{Math.round((a.fatigue.drop ?? 0) * 100)}%</span>) at frequency <span className="num font-semibold">{a.frequency?.toFixed(1)}</span>
                    {a.fatigue.frequencyRising && <span className="text-ink-3"> and rising</span>}.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" variant="primary" href={studioHref(a)}>Make a fresh variant</Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <Card title="Campaigns" description={`${r.campaigns.length} with spend in the last ${days} days`} pad={false}>
        <DataTable columns={campaignCols} rows={r.campaigns} rowKey={(c) => c.id} empty="No campaign spent in this range." />
      </Card>

      <Card title="Ads" description="Sorted by spend. Fatigue looks at the last 30 days." pad={false}>
        <DataTable columns={adCols} rows={r.ads.slice(0, 100)} rowKey={(a) => a.id} empty="No ad spent in this range." />
      </Card>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card title="Revenue by UTM source" description="Shopify orders, from the landing page's utm parameters">
          <BarList items={r.utm.bySource.slice(0, 8).map((s) => ({ label: s.source, value: s.revenue, hint: `${formatCount(s.orders)} orders` }))} format={formatInr} empty="No order in this range carried UTM parameters." />
          <p className="mt-4 text-[12.5px] leading-relaxed text-ink-3">
            {formatCount(r.utm.untagged.orders)} orders ({formatInr(r.utm.untagged.revenue)}) had no UTM.
            {metaSourceRevenue > 0 && <> UTM-tagged Facebook/Instagram orders: <b className="text-ink">{formatInr(metaSourceRevenue)}</b> vs <b className="text-ink">{formatInr(b.metaRevenue)}</b> Meta reports.</>}
            {' '}Add <code className="rounded bg-sunken px-1 font-mono text-[11.5px]">utm_source=facebook&amp;utm_campaign={'{{campaign.name}}'}</code> to your ads&apos; URL parameters to match campaigns.
          </p>
        </Card>
        <Card title="Orders by UTM campaign" pad={false}>
          <DataTable columns={utmCols} rows={r.utm.rows} rowKey={(u) => `${u.source}|${u.campaign}`} empty="No UTM-tagged orders in this range." />
        </Card>
      </div>
    </div>
  );
}
