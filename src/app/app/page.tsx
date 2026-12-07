import { BRAND } from '@/lib/brand';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { compareKpis, change } from '@/lib/commerce/kpis';
import { dailySeries } from '@/lib/analytics/daily';
import { addDaysKey, axisLabels, dayKey, startOfDay } from '@/lib/analytics/range';
import { listMoves } from '@/lib/agent/facts';
import { formatCount, formatInr } from '@/lib/format';
import Store from '@/models/Store';
import Workspace from '@/models/Workspace';
import Integration from '@/models/Integration';
import Automation from '@/models/Automation';
import User from '@/models/User';
import Invite from '@/models/Invite';
import Order from '@/models/Order';
import Checkout from '@/models/Checkout';
import MessageLog from '@/models/MessageLog';
import CompetitorEvent from '@/models/CompetitorEvent';
import { AreaChart, Button, Card, LinkTabs, StatGrid, cx } from '@/components/ui/kit';
import { Hl } from '@/components/ui/story';
import { MovesList } from '@/components/agent/MovesList';
import { SetupChecklist, type SetupStep } from '@/components/home/SetupChecklist';

export const metadata = { title: 'Home' };
export const dynamic = 'force-dynamic';

type Period = 'today' | '7d' | '30d';
const PERIODS: Array<{ id: Period; label: string; prev: string }> = [
  { id: 'today', label: 'Today', prev: 'vs yesterday, same hours' },
  { id: '7d', label: '7 days', prev: 'vs previous 7 days' },
  { id: '30d', label: '30 days', prev: 'vs previous 30 days' },
];

function greeting(d: Date, tz: string) {
  const h = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hourCycle: 'h23', timeZone: tz }).format(d));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default async function HomePage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const ctx = await requireWorkspace();
  const { period: rawPeriod } = await searchParams;
  const period: Period = PERIODS.find((p) => p.id === rawPeriod)?.id ?? '7d';
  const now = new Date();
  const [settings, stores, workspace] = await Promise.all([
    getSettings(ctx.workspaceId),
    Store.find({ workspaceId: ctx.ws, uninstalledAt: { $exists: false } }).select('shop name sync').lean(),
    Workspace.findById(ctx.ws).select('name onboarding').lean(),
  ]);
  const tz = settings.timezone || 'Asia/Kolkata';
  const first = (ctx.name ?? ctx.email).split(/[\s@]/)[0];
  const dateLine = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz }).format(now);

  if (stores.length === 0) return <Onboarding first={first} dateLine={dateLine} hello={greeting(now, tz)} canEdit={canEdit(ctx.role)} />;

  const todayKey = dayKey(now, tz);
  const todayStart = startOfDay(todayKey, tz);
  const tomorrow = startOfDay(addDaysKey(todayKey, 1), tz);
  const periodStart = period === 'today' ? todayStart : startOfDay(addDaysKey(todayKey, period === '7d' ? -6 : -29), tz);
  const chartStart = startOfDay(addDaysKey(todayKey, -29), tz);
  const day = new Date(now.getTime() - 86_400_000);

  const [kpis, series, moves, integrations, activeJourneys, users, invites, codPending, abandoned, failed, competitorToday] = await Promise.all([
    period === 'today' ? compareKpis(ctx.workspaceId, todayStart, now) : compareKpis(ctx.workspaceId, periodStart, tomorrow),
    dailySeries(ctx.workspaceId, chartStart, tomorrow, tz),
    listMoves(ctx.workspaceId, now).catch((err) => { console.error('[home] moves', err); return []; }),
    Integration.find({ workspaceId: ctx.ws }).select('provider status lastError').lean(),
    Automation.countDocuments({ workspaceId: ctx.ws, status: 'active' }),
    User.countDocuments({ workspaceId: ctx.ws }),
    Invite.countDocuments({ workspaceId: ctx.ws }),
    Order.countDocuments({ workspaceId: ctx.ws, 'codConfirmation.status': 'pending', cancelledAt: null }),
    Checkout.countDocuments({ workspaceId: ctx.ws, status: 'abandoned', abandonedAt: { $gte: day } }),
    MessageLog.countDocuments({ workspaceId: ctx.ws, status: 'failed', sentAt: { $gte: day } }),
    CompetitorEvent.countDocuments({ workspaceId: ctx.ws, at: { $gte: todayStart } }),
  ]);

  const connected = (p: string) => integrations.some((i) => i.provider === p && i.status === 'connected');
  const erroring = integrations.filter((i) => i.status === 'error');
  const imported = stores.some((s) => s.sync?.status === 'done');
  const syncing = stores.find((s) => s.sync?.status === 'running' || s.sync?.status === 'importing');

  const steps: SetupStep[] = [
    { id: 'shopify', label: 'Connect Shopify', body: `${BRAND.name} reads orders, customers and checkouts.`, done: true, href: '/app/settings', cta: 'Connect' },
    { id: 'import', label: 'Import your orders', body: syncing ? 'Importing now. This page fills in as it lands.' : 'Your full order history powers tiers and analytics.', done: imported, href: '/app/settings', cta: syncing ? 'See progress' : 'Start import' },
    { id: 'zaptick', label: 'Connect Zaptick', body: 'Send WhatsApp journeys and campaigns.', done: connected('zaptick'), href: '/app/integrations', cta: 'Connect' },
    { id: 'gokwik', label: 'Connect GoKwik', body: 'Recover GoKwik carts and use its COD risk flags.', done: connected('gokwik'), href: '/app/integrations', cta: 'Connect', optional: true },
    { id: 'journey', label: 'Turn on your first journey', body: 'Cart recovery is the usual first win.', done: activeJourneys > 0, href: '/app/journeys', cta: 'Pick a journey' },
    { id: 'team', label: 'Invite a teammate', body: 'Share the work and the approvals.', done: users > 1 || invites > 0, href: '/app/settings/team', cta: 'Invite' },
  ];
  const showChecklist = !workspace?.onboarding?.dismissedAt && steps.some((s) => !s.optional && !s.done);

  const c = kpis.current;
  const p = kpis.previous;
  const revDelta = change(c.revenue, p.revenue);
  const prevLabel = PERIODS.find((x) => x.id === period)!.prev;
  const total30 = series.reduce((s, d) => s + d.revenue, 0);

  const attention = [
    { n: codPending, label: 'COD orders waiting for confirmation', href: '/app/cod', icon: G.Phone, tone: 'warning' as const },
    { n: abandoned, label: 'carts abandoned in the last 24 hours', href: '/app/checkouts', icon: G.Cart, tone: 'neutral' as const },
    { n: failed, label: 'messages failed in the last 24 hours', href: '/app/messages', icon: G.Message, tone: 'danger' as const },
    { n: erroring.length, label: `integration${erroring.length === 1 ? '' : 's'} reporting errors`, href: '/app/integrations', icon: G.Integrations, tone: 'danger' as const },
    { n: competitorToday, label: 'competitor changes today', href: '/app/competitors', icon: G.Radar, tone: 'neutral' as const },
  ];
  const urgent = attention.filter((a) => a.n > 0);

  return (
    <div className="flex flex-col gap-6">
      <header className="rise flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-ink-3">{dateLine} · {stores.map((s) => s.name ?? s.shop).join(', ')}</p>
          <h1 className="mt-1 font-display text-[28px] font-semibold leading-tight tracking-[-0.03em]">{greeting(now, tz)}, {first}</h1>
          <p className="mt-1.5 text-[14.5px] text-ink-2">
            {c.orders
              ? <><Hl>{formatInr(c.revenue)}</Hl> from <Hl>{formatCount(c.orders)} orders</Hl> {period === 'today' ? 'so far today' : `in the last ${period === '7d' ? '7' : '30'} days`}{revDelta != null && <>, <Hl tone={revDelta >= 0 ? 'good' : 'bad'}>{revDelta >= 0 ? 'up' : 'down'} {Math.abs(revDelta).toFixed(1)}%</Hl> {prevLabel}</>}.</>
              : <>No orders {period === 'today' ? 'yet today' : 'in this period'}{syncing ? ' yet. Your history is still importing.' : '.'}</>}
          </p>
        </div>
        <Button href="/app/agent" icon={G.Agent}>Ask the agent</Button>
      </header>

      {showChecklist && <SetupChecklist steps={steps} canDismiss={canEdit(ctx.role)} />}

      <div className="rise rise-1">
        <div className="mb-3"><LinkTabs active={period} items={PERIODS.map((x) => ({ id: x.id, label: x.label, href: `/app?period=${x.id}` }))} /></div>
        <StatGrid
          items={[
            { label: 'Revenue', value: formatInr(c.revenue), delta: revDelta, hint: prevLabel },
            { label: 'Orders', value: formatCount(c.orders), delta: change(c.orders, p.orders) },
            { label: 'Average order value', value: c.orders ? formatInr(c.aov) : '–', delta: change(c.aov, p.aov) },
            { label: 'Repeat-customer orders', value: c.orders ? `${Math.round(c.repeatRate * 100)}%` : '–', delta: change(c.repeatRate, p.repeatRate), hint: 'from people who bought before' },
          ]}
        />
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-5">
          <Card title="Revenue, last 30 days" description={`${formatInr(total30)} net of refunds`} action={<Button size="sm" variant="ghost" href="/app/analytics">Analytics <ArrowRight className="size-3.5" /></Button>}>
            {total30 > 0
              ? <AreaChart data={series.map((d) => d.revenue)} labels={axisLabels(series.map((d) => d.day))} format={formatInr} height={210} />
              : <p className="py-12 text-center text-[13px] text-ink-3">{syncing ? 'Orders are importing. The chart fills in as they land.' : 'No orders in the last 30 days.'}</p>}
          </Card>

          <Card title="Needs attention" description={urgent.length ? 'Live counts. Click through to act.' : undefined} pad={false}>
            {urgent.length ? (
              <ul>
                {urgent.map((a) => (
                  <li key={a.href} className="border-b border-line last:border-0">
                    <Link href={a.href} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-surface-2/60">
                      <span className={cx('grid size-8 place-items-center rounded-lg', a.tone === 'danger' ? 'bg-danger-bg text-danger' : a.tone === 'warning' ? 'bg-warning-bg text-warning-text' : 'bg-surface-2 text-ink-2')}>
                        <a.icon className="size-4" />
                      </span>
                      <span className="num text-[16px] font-semibold">{formatCount(a.n)}</span>
                      <span className="flex-1 text-[13.5px] text-ink-2">{a.label}</span>
                      <ArrowRight className="size-4 text-ink-4" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-8 text-center text-[13px] text-ink-3">
                All clear. Nothing is waiting on you.
              </p>
            )}
          </Card>
        </div>

        <section className="rise rise-2 lg:sticky lg:top-[calc(var(--topbar-h,56px)+24px)]">
          <Card title="Agent moves" description="Proposed from your own data" action={moves.length > 3 ? <Button size="sm" variant="ghost" href="/app/agent">All {moves.length}</Button> : undefined}>
            <MovesList moves={moves.slice(0, 3)} compact canAct={canEdit(ctx.role)} />
          </Card>
        </section>
      </div>
    </div>
  );
}

function Onboarding({ first, dateLine, hello, canEdit: editable }: { first: string; dateLine: string; hello: string; canEdit: boolean }) {
  const steps = [
    { title: 'Connect your Shopify store', body: `${BRAND.name} imports your order history and keeps it in sync. It never changes your store without asking.`, href: '/app/settings', cta: 'Connect Shopify' },
    { title: 'See who your customers are', body: 'Everyone who bought is sorted into groups like Champions and At risk, each with a plan.', href: '/app/customers' },
    { title: 'Turn on cart recovery and COD confirmation', body: 'Connect Zaptick and the first journeys run on WhatsApp within minutes.', href: '/app/integrations' },
  ];
  return (
    <div className="flex flex-col gap-8">
      <header className="rise">
        <p className="text-[13px] text-ink-3">{dateLine}</p>
        <h1 className="mt-1.5 font-display text-[30px] font-semibold leading-tight tracking-[-0.03em]">{hello}, {first}. Let’s get your store in.</h1>
        <p className="mt-2 max-w-[680px] text-[15px] leading-relaxed text-ink-2">{BRAND.name} works on your real orders, carts and customers. Connect Shopify and this page becomes your daily view: revenue, what needs attention, and the moves worth making.</p>
      </header>
      <div className="rise rise-1 grid gap-4 lg:grid-cols-3">
        {steps.map((s, i) => (
          <Card key={s.title} className={i === 0 ? 'ring-2 ring-brand' : undefined}>
            <span className={cx('num grid size-7 place-items-center rounded-full text-[12.5px] font-semibold', i === 0 ? 'bg-brand text-brand-fg' : 'bg-surface-2 text-ink-3 ring-1 ring-line')}>{i + 1}</span>
            <p className="mt-4 text-[15px] font-semibold">{s.title}</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{s.body}</p>
            {s.cta && (
              <div className="mt-5">
                {editable ? <Button href={s.href} variant="primary" icon={G.Store}>{s.cta}</Button> : <p className="text-[12.5px] text-ink-3">Ask a workspace admin to connect the store.</p>}
              </div>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
