import Link from 'next/link';
import mongoose from 'mongoose';
import { BrandMark, BRAND_COLOR } from '@/components/brand/IntegrationLogo';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canAdmin, canEdit } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { listStatuses } from '@/lib/integrations/store';
import { formatCount, formatInr, maskPhone } from '@/lib/format';
import { messagedCheckouts, runsByCheckout } from '@/lib/checkout/messages';
import { RANGES, ago, dateTime, parseRange, pct, qs } from '@/lib/checkout/range';
import Store from '@/models/Store';
import Checkout, { type ICheckout } from '@/models/Checkout';
import Automation from '@/models/Automation';
import MessageLog from '@/models/MessageLog';
import { Badge, Button, Card, DataTable, EmptyState, Notice, PageHeader, Pager, ShareBar, StatGrid, cx, type Column, type Tone } from '@/components/ui/kit';
import { ActionButton } from '@/components/ui/forms';
import { DropFunnel, Hl } from '@/components/ui/story';
import { setupRecoveryJourney } from './actions';
import { CheckoutDetail, CopyLink, RecoverySettings, type CheckoutView, type TimelineItem } from './CheckoutsClient';

export const metadata = { title: 'Cart recovery' };
export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;
/** Funnel attribution looks at this many of the newest abandoned carts in the range. */
const FUNNEL_CAP = 5000;

const STATUS: Record<string, { label: string; tone: Tone }> = {
  open: { label: 'In checkout', tone: 'info' },
  abandoned: { label: 'Abandoned', tone: 'warning' },
  recovered: { label: 'Recovered', tone: 'success' },
  completed: { label: 'Ordered', tone: 'neutral' },
  expired: { label: 'Expired', tone: 'neutral' },
};
const STEP_LABEL: Record<string, string> = { cart: 'Cart', identify: 'Contact', address: 'Address', shipping: 'Shipping', payment: 'Payment', confirm: 'Review' };
const SOURCE_LABEL: Record<string, string> = { shopify: 'Shopify', gokwik: 'GoKwik', other: 'Other' };
const SOURCE_COLOR: Record<string, string> = { shopify: BRAND_COLOR.shopify!, gokwik: BRAND_COLOR.gokwik!, other: 'var(--text-4)' };

type Search = { range?: string; status?: string; source?: string; page?: string };

export default async function CheckoutsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await requireWorkspace();
  const sp = await searchParams;
  const range = parseRange(sp.range);
  const status = sp.status && STATUS[sp.status] ? sp.status : '';
  const source = sp.source && SOURCE_LABEL[sp.source] ? sp.source : '';
  const page = Math.max(1, Number(sp.page) || 1);
  const ws = ctx.ws;

  const [stores, statuses, settings, journey] = await Promise.all([
    Store.find({ workspaceId: ws, uninstalledAt: { $exists: false } }).select('shop').lean(),
    listStatuses(ctx.workspaceId),
    getSettings(ctx.workspaceId),
    Automation.findOne({ workspaceId: ws, preset: 'cart_recovery' }).select('_id status').lean(),
  ]);
  const hasStore = stores.length > 0;
  const gokwik = !!statuses.gokwik?.connected;
  const zaptick = !!statuses.zaptick?.connected;

  const header = (
    <PageHeader
      icon={G.Cart}
      title="Cart recovery"
      description="Shoppers who leave checkout, from Shopify and GoKwik, and the ones we brought back."
    />
  );

  if (!hasStore && !gokwik) {
    return (
      <div>
        {header}
        <Card>
          <EmptyState
            icon={G.Cart}
            title="Connect a checkout to see abandoned carts"
            body="Kartos reads carts from Shopify’s own checkout, or from GoKwik if you use Kwik Checkout. Connect whichever your store uses (or both)."
            steps={[
              { label: 'Connect your Shopify store (native checkout)', href: '/app/settings?tab=store' },
              { label: 'Connect GoKwik (Kwik Checkout carts)', href: '/app/integrations' },
            ]}
          />
        </Card>
      </div>
    );
  }

  /* ── Cohort: carts abandoned in the range ────────────────────── */
  const cohortMatch = { workspaceId: ws, abandonedAt: { $gte: range.from } };
  const [bySource, cohortIds, clicked, startedCount] = await Promise.all([
    Checkout.aggregate<{ _id: string; carts: number; value: number; recovered: number; recoveredValue: number }>([
      { $match: cohortMatch },
      { $group: {
        _id: { $ifNull: ['$source', 'shopify'] },
        carts: { $sum: 1 },
        value: { $sum: '$total' },
        recovered: { $sum: { $cond: [{ $eq: ['$status', 'recovered'] }, 1, 0] } },
        recoveredValue: { $sum: { $cond: [{ $eq: ['$status', 'recovered'] }, { $ifNull: ['$recoveredValue', '$total'] }, 0] } },
      } },
    ]),
    Checkout.find(cohortMatch).sort({ abandonedAt: -1 }).limit(FUNNEL_CAP).select('_id').lean(),
    Checkout.countDocuments({ ...cohortMatch, 'recovery.status': { $in: ['clicked', 'converted'] } }),
    Checkout.countDocuments({ workspaceId: ws, createdAt: { $gte: range.from } }),
  ]);
  const totals = bySource.reduce((a, s) => ({ carts: a.carts + s.carts, value: a.value + s.value, recovered: a.recovered + s.recovered, recoveredValue: a.recoveredValue + s.recoveredValue }), { carts: 0, value: 0, recovered: 0, recoveredValue: 0 });
  const { messaged } = await messagedCheckouts(ctx.workspaceId, cohortIds.map((c) => c._id as mongoose.Types.ObjectId));
  const funnelCapped = totals.carts > FUNNEL_CAP;

  /* ── Table ───────────────────────────────────────────────────── */
  const tableMatch: Record<string, unknown> = { workspaceId: ws, lastActivityAt: { $gte: range.from } };
  if (source) tableMatch.source = source === 'shopify' ? { $in: ['shopify', null] } : source;
  const statusCounts = await Checkout.aggregate<{ _id: string; n: number }>([{ $match: tableMatch }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
  const countOf = (s: string) => statusCounts.find((x) => x._id === s)?.n ?? 0;
  const allCount = statusCounts.reduce((s, x) => s + x.n, 0);
  if (status) tableMatch.status = status;
  const tableTotal = status ? countOf(status) : allCount;
  const rows = await Checkout.find(tableMatch).sort({ lastActivityAt: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean();

  // Messages for the rows on this page (for the detail sheet).
  const runs = await runsByCheckout(ctx.workspaceId, rows.map((r) => r._id as mongoose.Types.ObjectId));
  const runIds = [...runs.values()].flat();
  const logs = runIds.length
    ? await MessageLog.find({ workspaceId: ws, 'source.runId': { $in: runIds } }).sort({ sentAt: 1 }).select('channel template status error sentAt source.runId').lean()
    : [];
  const runToCheckout = new Map<string, string>();
  for (const [c, ids] of runs) for (const r of ids) runToCheckout.set(String(r), c);
  const msgsByCheckout = new Map<string, typeof logs>();
  for (const l of logs) {
    const c = runToCheckout.get(String(l.source?.runId));
    if (c) msgsByCheckout.set(c, [...(msgsByCheckout.get(c) ?? []), l]);
  }

  const views = rows.map((r) => toView(r, msgsByCheckout.get(String(r._id)) ?? []));
  const viewById = new Map(views.map((v) => [v.id, v]));
  const href = (p: Partial<Search>) => `/app/checkouts${qs({ range: range.id, status, source, ...p, ...(p.page ? {} : { page: undefined }) })}`;

  const columns: Column<(typeof rows)[number]>[] = [
    { key: 'who', label: 'Customer', render: (r) => <CheckoutDetail c={viewById.get(String(r._id))!} /> },
    { key: 'items', label: 'Items', render: (r) => (
      <span className="block max-w-[260px] truncate text-ink-2">
        {r.items[0]?.title ?? '–'}{r.items.length > 1 && <span className="text-ink-3"> +{r.items.length - 1} more</span>}
      </span>
    ) },
    { key: 'value', label: 'Value', align: 'right', render: (r) => formatInr(r.total) },
    { key: 'stage', label: 'Stopped at', render: (r) => <span className="text-ink-2">{STEP_LABEL[r.step] ?? r.step}</span> },
    { key: 'source', label: 'Source', render: (r) => (
      <BrandMark id={r.source ?? 'shopify'} label={SOURCE_LABEL[r.source ?? 'shopify']} className="text-[12.5px] text-ink-2" />
    ) },
    { key: 'status', label: 'Status', render: (r) => <Badge tone={STATUS[r.status]?.tone} dot>{STATUS[r.status]?.label ?? r.status}</Badge> },
    { key: 'when', label: 'Last activity', render: (r) => <span className="whitespace-nowrap text-ink-3">{ago(r.lastActivityAt)}</span> },
    { key: 'link', label: 'Recovery link', render: (r) => r.recoveryUrl ? <CopyLink url={r.recoveryUrl} /> : <span className="text-ink-4">–</span> },
  ];

  const journeyLive = journey?.status === 'active';
  const canChange = canEdit(ctx.role);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        icon={G.Cart}
        title="Cart recovery"
        description={totals.carts
          ? <>In the last {range.label}, <Hl tone="bad">{formatCount(totals.carts)} carts</Hl> worth <b>{formatInr(totals.value)}</b> were left behind. Recovery brought back <Hl tone={totals.recovered ? 'good' : 'neutral'}>{formatInr(totals.recoveredValue)}</Hl>.</>
          : <>No abandoned carts in the last {range.label}{startedCount ? <>, out of <b>{formatCount(startedCount)}</b> checkouts started</> : ''}.</>}
        actions={
          <>
            <RecoverySettings firstNudgeMinutes={settings.recovery.firstNudgeMinutes} maxDiscountPct={settings.recovery.maxDiscountPct} canAdmin={canAdmin(ctx.role)} />
            {journey
              ? <Button variant={journeyLive ? 'secondary' : 'primary'} href={`/app/journeys/${String(journey._id)}`}>{journeyLive ? 'Recovery journey' : 'Finish recovery journey'}</Button>
              : canChange && <ActionButton action={setupRecoveryJourney} variant="primary" size="md">Set up recovery journey</ActionButton>}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {RANGES.map((r) => (
            <Link key={r.id} href={`/app/checkouts${qs({ range: r.id, status, source })}`} scroll={false}
              className={cx('rounded-md px-2.5 py-1 text-[12.5px] font-medium ring-1 transition-colors', r.id === range.id ? 'bg-ink text-canvas ring-ink' : 'text-ink-2 ring-line hover:bg-surface-2')}>
              {r.label}
            </Link>
          ))}
        </div>
      </PageHeader>

      {!gokwik && (
        <Notice tone="brand" icon={G.Bolt} title="Using GoKwik checkout?" action={<Button size="sm" href="/app/integrations">Connect GoKwik</Button>}>
          Connect it to recover carts dropped in Kwik Checkout. Shopify never sees those carts.
        </Notice>
      )}
      {!hasStore && (
        <Notice tone="neutral" title="Shopify isn’t connected" action={<Button size="sm" href="/app/settings?tab=store">Connect store</Button>}>
          GoKwik carts arrive, but orders (and so recoveries) are matched from Shopify. Connect your store to credit recovered revenue.
        </Notice>
      )}
      {(!journey || !journeyLive) && (
        <Notice tone="warning" title={journey ? 'Your recovery journey is not live' : 'No recovery journey yet'}
          action={journey ? <Button size="sm" href={`/app/journeys/${String(journey._id)}`}>Open journey</Button> : canChange ? <ActionButton action={setupRecoveryJourney} variant="primary">Set up</ActionButton> : undefined}>
          Abandoned carts are tracked, but nobody is being messaged.{!zaptick && ' Recovery messages go out on WhatsApp through Zaptick, so connect it too.'}
        </Notice>
      )}

      <StatGrid
        items={[
          { label: 'Carts abandoned', value: formatCount(totals.carts), hint: startedCount ? `${pct(totals.carts, startedCount)} of ${formatCount(startedCount)} checkouts started` : `last ${range.label}` },
          { label: 'Value at stake', value: formatInr(totals.value), hint: totals.carts ? `avg ${formatInr(totals.value / totals.carts)} a cart` : undefined },
          { label: 'Recovered', value: formatInr(totals.recoveredValue), tone: totals.recoveredValue ? 'good' : undefined, hint: `${formatCount(totals.recovered)} ${totals.recovered === 1 ? 'order' : 'orders'}` },
          { label: 'Recovery rate', value: pct(totals.recovered, totals.carts), hint: totals.carts ? 'recovered ÷ abandoned' : 'no carts yet' },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <Card title="Where carts come from" description={`Abandoned in the last ${range.label}`}>
          {totals.carts ? (
            <div className="flex flex-col gap-5">
              <ShareBar parts={['shopify', 'gokwik', 'other'].map((s) => ({ label: SOURCE_LABEL[s]!, value: bySource.find((x) => x._id === s)?.carts ?? 0, color: SOURCE_COLOR[s]! }))} />
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">
                    <th className="pb-2 font-semibold">Source</th><th className="pb-2 text-right font-semibold">Carts</th><th className="pb-2 text-right font-semibold">Value</th><th className="pb-2 text-right font-semibold">Recovered</th>
                  </tr>
                </thead>
                <tbody className="num">
                  {bySource.sort((a, b) => b.carts - a.carts).map((s) => (
                    <tr key={s._id} className="border-t border-line">
                      <td className="py-2 font-sans">{SOURCE_LABEL[s._id] ?? s._id}</td>
                      <td className="py-2 text-right">{formatCount(s.carts)}</td>
                      <td className="py-2 text-right">{formatInr(s.value)}</td>
                      <td className="py-2 text-right">{formatInr(s.recoveredValue)} <span className="text-ink-3">· {pct(s.recovered, s.carts)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="py-6 text-center text-[13px] text-ink-3">No abandoned carts in this range.</p>}
        </Card>

        <Card title="Recovery funnel" description={funnelCapped ? `Newest ${formatCount(FUNNEL_CAP)} abandoned carts in the range` : `Carts abandoned in the last ${range.label}`}>
          {totals.carts ? (
            <DropFunnel
              steps={[
                { label: 'Abandoned', value: funnelCapped ? FUNNEL_CAP : totals.carts },
                { label: 'Messaged', value: messaged.size, lostBecause: journeyLive ? 'no phone, opted out or capped' : 'recovery journey is off' },
                ...(clicked > 0 && clicked <= messaged.size && clicked >= totals.recovered ? [{ label: 'Clicked', value: clicked, lostBecause: 'didn’t open the link' }] : []),
                { label: 'Recovered', value: Math.min(totals.recovered, messaged.size), lostBecause: 'came back but didn’t pay' },
              ]}
            />
          ) : <p className="py-6 text-center text-[13px] text-ink-3">The funnel fills in once carts are abandoned.</p>}
        </Card>
      </div>

      <Card pad={false} title="Checkouts" description={`Active in the last ${range.label}. Open a row for its timeline and messages.`}
        action={
          <div className="flex items-center gap-1">
            {(['', 'shopify', 'gokwik'] as const).map((s) => (
              <Link key={s || 'all'} href={href({ source: s || undefined })} scroll={false}
                className={cx('rounded-md px-2 py-1 text-[12px] font-medium', s === source ? 'bg-surface-2 text-ink ring-1 ring-line' : 'text-ink-3 hover:text-ink')}>
                {s ? <BrandMark id={s} label={SOURCE_LABEL[s]} size={14} /> : 'All sources'}
              </Link>
            ))}
          </div>
        }>
        <div className="px-5 pt-2">
          <div className="flex gap-1 overflow-x-auto border-b border-line">
            {[['', 'All', allCount] as const, ...(['abandoned', 'recovered', 'open', 'completed', 'expired'] as const).map((s) => [s, STATUS[s]!.label, countOf(s)] as const)].map(([id, label, n]) => (
              <Link key={id || 'all'} href={href({ status: id || undefined })} scroll={false}
                className={cx('relative -mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1 text-[13px] font-medium', id === status ? 'border-brand text-ink' : 'border-transparent text-ink-3 hover:text-ink')}>
                {label}<span className={cx('num rounded-full px-1.5 text-[11px]', id === status ? 'bg-brand-subtle text-brand' : 'bg-surface-2 text-ink-3')}>{formatCount(n)}</span>
              </Link>
            ))}
          </div>
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => String(r._id)}
          empty={<EmptyState compact icon={G.Cart} title="No checkouts match" body={status || source ? 'Try another status or source.' : `Nothing in the last ${range.label}. Carts appear here as shoppers check out.`} />}
        />
        <Pager page={page} pageSize={PAGE_SIZE} total={tableTotal} hrefFor={(p) => href({ page: String(p) })} />
      </Card>
    </div>
  );
}

type Row = Omit<ICheckout, keyof mongoose.Document> & { _id: unknown };
type Log = { channel: string; template?: string; status: string; error?: string; sentAt: Date };

function toView(r: Row, logs: Log[]): CheckoutView {
  const src = r.source ?? 'shopify';
  const who = r.name ?? (r.phone ? maskPhone(r.phone) : r.email) ?? 'Unknown shopper';
  const timeline: Array<TimelineItem & { t: number }> = [];
  const push = (d: Date | undefined, label: string, tone: TimelineItem['tone'], detail?: string) => {
    if (d) timeline.push({ t: new Date(d).getTime(), at: dateTime(d), label, tone, detail });
  };
  push(r.createdAt, `Entered ${SOURCE_LABEL[src]} checkout`, 'neutral');
  if (r.lastActivityAt && Math.abs(new Date(r.lastActivityAt).getTime() - new Date(r.createdAt).getTime()) > 60_000) push(r.lastActivityAt, 'Last activity', 'neutral', STEP_LABEL[r.step]);
  push(r.abandonedAt, 'Marked abandoned', 'warning', r.abandonEventAt ? 'recovery journey notified' : 'too old to nudge');
  for (const l of logs) push(l.sentAt, `${l.template ?? 'Message'} ${l.status === 'failed' ? 'failed' : 'sent'}`, l.status === 'failed' ? 'danger' : 'brand', l.channel);
  if (r.status === 'recovered') push(r.recoveredAt ?? r.completedAt, 'Recovered: order placed', 'success', r.recoveredValue != null ? formatInr(r.recoveredValue) : undefined);
  else if (r.status === 'completed') push(r.completedAt, 'Ordered', 'success', r.orderId ? `#${r.orderId}` : undefined);
  push(r.expiredAt, 'Expired after 7 quiet days', 'neutral');
  timeline.sort((a, b) => a.t - b.t);

  const addr = r.address;
  return {
    id: String(r._id),
    who,
    phone: r.phone,
    email: r.email,
    source: SOURCE_LABEL[src] ?? src,
    sourceId: src,
    status: r.status,
    statusLabel: STATUS[r.status]?.label ?? r.status,
    statusTone: STATUS[r.status]?.tone ?? 'neutral',
    stage: STEP_LABEL[r.step] ?? r.step,
    dropStage: r.dropStage,
    total: formatInr(r.total),
    items: r.items.map((i) => ({ title: i.title, qty: i.qty, price: formatInr(i.price), image: i.image })),
    address: addr ? [addr.line1, addr.line2, addr.city, addr.state, addr.pincode].filter(Boolean).join(', ') || undefined : undefined,
    recoveryUrl: r.recoveryUrl,
    providerRisk: r.providerRisk,
    utm: r.utm ? [r.utm.source, r.utm.medium, r.utm.campaign].filter(Boolean).join(' / ') || undefined : undefined,
    recovered: r.status === 'recovered' && r.recoveredValue != null ? formatInr(r.recoveredValue) : undefined,
    orderId: r.orderId,
    timeline: timeline.map(({ t: _t, ...rest }) => rest),
    messages: logs.map((l) => ({ at: dateTime(l.sentAt), template: l.template, status: l.status, error: l.error, channel: l.channel === 'whatsapp' ? 'WhatsApp' : l.channel })),
  };
}
