import Link from 'next/link';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { formatCount, formatInr } from '@/lib/format';
import { offerUsage } from '@/lib/offers/usage';
import { qs } from '@/lib/checkout/range';
import Store from '@/models/Store';
import Offer from '@/models/Offer';
import { Badge, Button, Card, DataTable, EmptyState, Notice, PageHeader, StatGrid, cx, type Column, type Tone } from '@/components/ui/kit';
import { ActionButton } from '@/components/ui/forms';
import { Hl } from '@/components/ui/story';
import { deactivateOffer } from './actions';
import { CreateOffer } from './CreateOffer';

export const metadata = { title: 'Offers' };
export const dynamic = 'force-dynamic';

const PURPOSE: Record<string, string> = { general: 'General', recovery: 'Cart recovery', winback: 'Win-back', prepaid: 'Prepaid nudge', loyalty: 'Loyalty' };
const STATE: Record<string, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'success' },
  scheduled: { label: 'Scheduled', tone: 'info' },
  expired: { label: 'Expired', tone: 'neutral' },
  used_up: { label: 'Used up', tone: 'neutral' },
  disabled: { label: 'Off', tone: 'neutral' },
  failed: { label: 'Failed', tone: 'danger' },
};

export default async function OffersPage({ searchParams }: { searchParams: Promise<{ purpose?: string }> }) {
  const ctx = await requireWorkspace();
  const { purpose: rawPurpose } = await searchParams;
  const purpose = rawPurpose && PURPOSE[rawPurpose] ? rawPurpose : '';
  const ws = ctx.ws;

  const [store, settings] = await Promise.all([
    Store.findOne({ workspaceId: ws, uninstalledAt: { $exists: false } }).sort({ installedAt: 1 }).select('shop name scope').lean(),
    getSettings(ctx.workspaceId),
  ]);

  if (!store) {
    return (
      <div>
        <PageHeader icon={G.Offer} title="Offers" description="Discount codes Kartos creates in Shopify, and the revenue each one brings in." />
        <Card>
          <EmptyState
            icon={G.Offer}
            title="Connect Shopify to create offers"
            body="Offers are real Shopify discount codes. Recovery journeys, win-backs and loyalty rewards create them here too."
            action={<Button variant="primary" href="/app/settings?tab=store">Connect store</Button>}
          />
        </Card>
      </div>
    );
  }

  const [offers, purposeCounts] = await Promise.all([
    Offer.find({ workspaceId: ws, ...(purpose ? { purpose } : {}) }).sort({ createdAt: -1 }).limit(200).lean(),
    Offer.aggregate<{ _id: string; n: number }>([{ $match: { workspaceId: ws } }, { $group: { _id: '$purpose', n: { $sum: 1 } } }]),
  ]);
  const usage = await offerUsage(ctx.workspaceId, offers.map((o) => o.code));
  const now = new Date();
  const state = (o: (typeof offers)[number]) => {
    if (o.status === 'disabled' || o.status === 'failed') return o.status;
    const used = usage.get(o.code)?.uses ?? 0;
    if (o.endsAt && o.endsAt < now) return 'expired';
    if (o.usageLimit && used >= o.usageLimit) return 'used_up';
    if (o.startsAt > now) return 'scheduled';
    return 'active';
  };
  const totals = offers.reduce((a, o) => {
    const u = usage.get(o.code);
    return { uses: a.uses + (u?.uses ?? 0), revenue: a.revenue + (u?.revenue ?? 0), active: a.active + (state(o) === 'active' ? 1 : 0) };
  }, { uses: 0, revenue: 0, active: 0 });
  const allCount = purposeCounts.reduce((s, x) => s + x.n, 0);
  const editor = canEdit(ctx.role);
  const scopeOk = !store.scope || store.scope.includes('write_discounts');

  const columns: Column<(typeof offers)[number]>[] = [
    { key: 'code', label: 'Code', render: (o) => (
      <span className="block">
        <span className="font-mono text-[12.5px] font-semibold">{o.code}</span>
        {o.title && o.title !== o.code && <span className="block max-w-[240px] truncate text-[12px] text-ink-3">{o.title}</span>}
      </span>
    ) },
    { key: 'type', label: 'Offer', render: (o) => (
      <span className="text-ink-2">
        {o.kind === 'free_shipping' ? 'Free shipping' : o.kind === 'percent' ? `${o.value}% off` : `${formatInr(o.value)} off`}
        {o.minSubtotal ? <span className="text-ink-3"> over {formatInr(o.minSubtotal)}</span> : null}
      </span>
    ) },
    { key: 'purpose', label: 'Purpose', render: (o) => <span className="text-ink-2">{PURPOSE[o.purpose ?? 'general']}</span> },
    { key: 'status', label: 'Status', render: (o) => { const s = STATE[state(o)]!; return <Badge tone={s.tone} dot>{s.label}</Badge>; } },
    { key: 'dates', label: 'Runs', render: (o) => (
      <span className="whitespace-nowrap text-[12.5px] text-ink-3">
        {o.startsAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}
        {' → '}{o.endsAt ? o.endsAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : 'no end'}
      </span>
    ) },
    { key: 'uses', label: 'Uses', align: 'right', render: (o) => <>{formatCount(usage.get(o.code)?.uses ?? 0)}{o.usageLimit ? <span className="text-ink-3"> / {formatCount(o.usageLimit)}</span> : null}</> },
    { key: 'revenue', label: 'Revenue', align: 'right', render: (o) => formatInr(usage.get(o.code)?.revenue ?? 0) },
    { key: 'act', label: '', align: 'right', render: (o) => editor && o.status !== 'disabled' && o.shopifyId && ['active', 'scheduled', 'used_up'].includes(state(o))
      ? <ActionButton action={deactivateOffer.bind(null, String(o._id))} variant="danger" confirm={`Turn off ${o.code}? Shoppers can no longer use it.`}>Deactivate</ActionButton>
      : null },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        icon={G.Offer}
        title="Offers"
        description={allCount
          ? <>Discount codes Kartos created in <b>{store.name ?? store.shop}</b>. They were used <Hl>{formatCount(totals.uses)}</Hl> times on orders worth <Hl tone={totals.revenue ? 'good' : 'neutral'}>{formatInr(totals.revenue)}</Hl>.</>
          : <>Discount codes Kartos creates in <b>{store.name ?? store.shop}</b>, and the revenue each one brings in.</>}
        actions={editor && scopeOk ? <CreateOffer shop={store.name ?? store.shop} maxDiscountPct={settings.recovery.maxDiscountPct} /> : undefined}
      />

      {!scopeOk && (
        <Notice tone="warning" title="Kartos can’t create discounts in this store yet" action={<Button size="sm" href="/app/settings?tab=store">Reconnect store</Button>}>
          The store was connected before discount access was added. Reconnect it to grant the write_discounts permission.
        </Notice>
      )}

      {allCount > 0 && (
        <StatGrid
          items={[
            { label: 'Active codes', value: formatCount(totals.active), hint: purpose ? PURPOSE[purpose] : `of ${formatCount(offers.length)} created` },
            { label: 'Times used', value: formatCount(totals.uses), hint: 'on non-cancelled orders' },
            { label: 'Revenue with these codes', value: formatInr(totals.revenue), tone: totals.revenue ? 'good' : undefined, hint: 'net of refunds' },
          ]}
        />
      )}

      <Card pad={false}>
        {allCount > 0 && (
          <div className="px-5 pt-3">
            <div className="flex gap-1 overflow-x-auto border-b border-line">
              {[['', 'All', allCount] as const, ...Object.entries(PURPOSE).map(([id, label]) => [id, label, purposeCounts.find((p) => p._id === id)?.n ?? 0] as const).filter(([, , n]) => n > 0)].map(([id, label, n]) => (
                <Link key={id || 'all'} href={`/app/offers${qs({ purpose: id })}`} scroll={false}
                  className={cx('relative -mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1 text-[13px] font-medium', id === purpose ? 'border-brand text-ink' : 'border-transparent text-ink-3 hover:text-ink')}>
                  {label}<span className={cx('num rounded-full px-1.5 text-[11px]', id === purpose ? 'bg-brand-subtle text-brand' : 'bg-surface-2 text-ink-3')}>{formatCount(n)}</span>
                </Link>
              ))}
            </div>
          </div>
        )}
        <DataTable
          columns={columns}
          rows={offers}
          rowKey={(o) => String(o._id)}
          empty={
            <EmptyState
              icon={G.Offer}
              title={purpose ? `No ${PURPOSE[purpose]!.toLowerCase()} offers` : 'No offers yet'}
              body="Create a code here, or let recovery and win-back journeys mint single-use codes for each shopper."
              action={editor && scopeOk ? <CreateOffer shop={store.name ?? store.shop} maxDiscountPct={settings.recovery.maxDiscountPct} /> : undefined}
            />
          }
        />
        {offers.length >= 200 && <p className="border-t border-line px-5 py-3 text-[12.5px] text-ink-3">Showing the newest 200 offers.</p>}
      </Card>
    </div>
  );
}
