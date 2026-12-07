import { Check } from 'lucide-react';
import { requireWorkspace, canAdmin } from '@/lib/auth/guard';
import Store from '@/models/Store';
import { INTEGRATIONS, type IntegrationInfo } from '@/lib/integrations/catalog';
import { listStatuses } from '@/lib/integrations/store';
import { Button, PageHeader, cx } from '@/components/ui/kit';
import { Hl } from '@/components/ui/story';
import { IntegrationLogo } from '@/components/brand/IntegrationLogo';
import * as G from '@/components/brand/glyphs';
import { BRAND } from '@/lib/brand';
import { ConnectDialog, type CardState } from './ConnectDialog';

export const metadata = { title: 'Integrations' };
export const dynamic = 'force-dynamic';

type Health = { tone: 'live' | 'waiting' | 'error' | 'off'; label: string; detail?: string };

const SECTIONS: Array<{ tier: IntegrationInfo['tier']; title: string; line: string }> = [
  { tier: 'essential', title: 'Essentials', line: 'The two connections everything else runs on.' },
  { tier: 'recommended', title: 'Recommended', line: 'Each one switches on a whole part of the product.' },
  { tier: 'optional', title: 'Extras', line: 'Sharper data and more creative firepower.' },
];

function ago(d?: Date | string | null): string | undefined {
  if (!d) return undefined;
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default async function IntegrationsPage() {
  const ctx = await requireWorkspace();
  const [statuses, stores] = await Promise.all([
    listStatuses(ctx.workspaceId),
    Store.find({ workspaceId: ctx.ws, uninstalledAt: { $exists: false } }).select('shop name lastWebhookAt sync').lean(),
  ]);
  const admin = canAdmin(ctx.role);

  const state = (i: IntegrationInfo): CardState => {
    if (i.id === 'shopify') return { connected: stores.length > 0, secretsSet: [], config: {}, eventsReceived: 0 };
    const s = statuses[i.id];
    return {
      connected: !!s?.connected,
      secretsSet: s?.secretsSet ?? [],
      config: s?.config ?? {},
      inboundUrl: s?.inboundUrl,
      lastEventAt: s?.lastEventAt?.toISOString(),
      eventsReceived: s?.eventsReceived ?? 0,
      lastDelivery: admin && s?.lastDelivery ? {
        at: new Date(s.lastDelivery.at).toISOString(),
        saved: s.lastDelivery.saved,
        skipped: s.lastDelivery.skipped ?? [],
        json: JSON.stringify(s.lastDelivery.payload, null, 2) ?? '',
      } : undefined,
    };
  };

  const health = (i: IntegrationInfo): Health => {
    if (i.id === 'shopify') {
      if (!stores.length) return { tone: 'off', label: 'Not connected' };
      const syncing = stores.find((s) => s.sync?.status === 'running' || s.sync?.status === 'importing');
      if (syncing) return { tone: 'waiting', label: 'Importing history', detail: `${(syncing.sync?.ordersImported ?? 0).toLocaleString('en-IN')} orders so far` };
      const failed = stores.find((s) => s.sync?.status === 'failed');
      if (failed) return { tone: 'error', label: 'Import failed', detail: failed.sync?.error ?? undefined };
      const last = stores.map((s) => s.lastWebhookAt).filter(Boolean).sort().pop();
      return { tone: 'live', label: 'Live', detail: last ? `Last order event ${ago(last)}` : 'Waiting for the first order event' };
    }
    const s = statuses[i.id];
    if (s?.status === 'error') return { tone: 'error', label: 'Needs attention', detail: s.lastError ?? undefined };
    if (!s?.connected) return { tone: 'off', label: 'Not connected' };
    if (i.inbound && !s.eventsReceived) {
      return { tone: 'waiting', label: 'Waiting for first event', detail: i.id === 'gokwik' ? 'Paste your webhook URL in Kwik Checkout' : 'Paste your webhook URL in their dashboard' };
    }
    if (i.inbound && s.lastDelivery && !s.lastDelivery.saved && s.lastDelivery.skipped?.length) {
      return { tone: 'error', label: 'Last payload skipped', detail: `${s.lastDelivery.skipped[0]}. Open ${i.name} to see the payload.` };
    }
    if (i.inbound) return { tone: 'live', label: 'Live', detail: `${s.eventsReceived.toLocaleString('en-IN')} events · last ${ago(s.lastEventAt)}` };
    const summary = typeof s.config.summary === 'string' ? s.config.summary : undefined;
    return { tone: 'live', label: 'Connected', detail: summary ?? (s.connectedAt ? `Verified ${ago(s.connectedAt)}` : undefined) };
  };

  const order = [...INTEGRATIONS].sort((a, b) => ['essential', 'recommended', 'optional'].indexOf(a.tier) - ['essential', 'recommended', 'optional'].indexOf(b.tier));
  const connectedCount = INTEGRATIONS.filter((i) => state(i).connected).length;
  const next = order.find((i) => !state(i).connected && i.tier !== 'optional') ?? order.find((i) => !state(i).connected);
  const attention = INTEGRATIONS.filter((i) => health(i).tone === 'error');

  return (
    <div>
      <PageHeader
        icon={G.Integrations}
        title="Integrations"
        description={<>The tools {BRAND.name} works through. <Hl tone={connectedCount ? 'good' : 'neutral'}>{connectedCount} of {INTEGRATIONS.length} connected</Hl>. Keys are verified before they are saved, encrypted at rest, and only admins can change them.</>}
      />

      {/* Setup band: progress across every integration, and the one to do next. */}
      <section className="rise rise-1 mb-9 overflow-hidden rounded-2xl bg-surface shadow-card ring-1 ring-line">
        <div className="flex flex-wrap items-center gap-x-10 gap-y-5 p-5 sm:p-6">
          <div className="min-w-[260px] flex-1">
            <p className="text-[12px] font-medium text-ink-3">Setup</p>
            <p className="mt-0.5 font-display text-[22px] font-semibold tracking-[-0.02em]">
              <span className="num">{connectedCount}</span><span className="text-ink-4"> / {INTEGRATIONS.length}</span> connected
            </p>
            <div className="mt-3 flex gap-1">
              {order.map((i) => {
                const h = health(i);
                return (
                  <span
                    key={i.id}
                    title={`${i.name}: ${h.label}`}
                    className={cx('h-1.5 flex-1 rounded-full', h.tone === 'live' ? 'bg-hit' : h.tone === 'waiting' ? 'bg-warning' : h.tone === 'error' ? 'bg-danger' : 'bg-surface-2 ring-1 ring-inset ring-line')}
                  />
                );
              })}
            </div>
          </div>
          {next ? (
            <div className="flex min-w-[300px] flex-1 items-center gap-3.5 rounded-xl bg-surface-2 p-3.5 ring-1 ring-line">
              <IntegrationLogo id={next.id} size={36} />
              <div className="min-w-0 flex-1">
                <p className="text-[11.5px] font-medium text-ink-3">Recommended next</p>
                <p className="truncate text-[13.5px] font-semibold">{next.name}</p>
                <p className="truncate text-[12.5px] text-ink-2">{next.nextReason}</p>
              </div>
              {next.id === 'shopify'
                ? <Button size="sm" href="/app/settings?tab=store">Connect</Button>
                : <ConnectDialog info={next} state={state(next)} canAdmin={admin} />}
            </div>
          ) : (
            <div className="flex items-center gap-2.5 text-[13.5px] font-medium text-success-text">
              <span className="grid size-7 place-items-center rounded-full bg-success-bg"><Check className="size-4" /></span>
              Everything is connected.
            </div>
          )}
        </div>
        {attention.length > 0 && (
          <div className="border-t border-line bg-danger-bg/60 px-6 py-2.5 text-[12.5px] text-danger">
            {attention.map((i) => i.name).join(', ')} {attention.length === 1 ? 'needs' : 'need'} attention: open {attention.length === 1 ? 'it' : 'them'} below to reconnect.
          </div>
        )}
      </section>

      <div className="flex flex-col gap-10">
        {SECTIONS.map((sec, si) => {
          const items = order.filter((i) => i.tier === sec.tier);
          if (!items.length) return null;
          return (
            <section key={sec.tier} className={cx('rise', `rise-${Math.min(si + 2, 4)}`)}>
              <div className="mb-3.5 flex items-baseline gap-3">
                <h2 className="font-display text-[16px] font-semibold tracking-[-0.01em]">{sec.title}</h2>
                <p className="text-[12.5px] text-ink-3">{sec.line}</p>
              </div>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {items.map((i) => <IntegrationCard key={i.id} info={i} state={state(i)} health={health(i)} admin={admin} stores={i.id === 'shopify' ? stores.map((s) => s.name ?? s.shop) : undefined} />)}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

const TONE: Record<Health['tone'], { dot: string; pill: string }> = {
  live: { dot: 'bg-success', pill: 'bg-success-bg text-success-text' },
  waiting: { dot: 'bg-warning', pill: 'bg-warning-bg text-warning-text' },
  error: { dot: 'bg-danger', pill: 'bg-danger-bg text-danger' },
  off: { dot: 'bg-ink-4', pill: 'bg-surface-2 text-ink-3' },
};

function IntegrationCard({ info, state, health, admin, stores }: { info: IntegrationInfo; state: CardState; health: Health; admin: boolean; stores?: string[] }) {
  const t = TONE[health.tone];
  return (
    <article className={cx(
      'group flex flex-col rounded-2xl bg-surface shadow-card ring-1 transition-[box-shadow] duration-200 hover:shadow-pop',
      health.tone === 'error' ? 'ring-[color-mix(in_oklab,var(--danger)_45%,var(--border))]' : 'ring-line',
    )}>
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start gap-3.5">
          <IntegrationLogo id={info.id} size={42} />
          <div className="min-w-0 flex-1 pt-0.5">
            <h3 className="text-[15px] font-semibold tracking-[-0.01em]">{info.name}</h3>
            <p className="truncate text-[12px] text-ink-3">{stores?.length ? stores.join(', ') : info.category}</p>
          </div>
          <span className={cx('inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-[3px] text-[11.5px] font-medium', t.pill)}>
            <span className={cx('size-1.5 rounded-full', t.dot, health.tone === 'live' && 'hit-live')} />
            {health.label}
          </span>
        </div>
        <p className="mt-3.5 text-[13px] leading-relaxed text-ink-2">{info.summary}</p>
        <ul className="mt-3.5 flex flex-col gap-1.5">
          {info.unlocks.map((u) => (
            <li key={u} className="flex items-start gap-2 text-[12.5px] text-ink-2">
              <Check className={cx('mt-[3px] size-3 shrink-0', state.connected ? 'text-success' : 'text-ink-4')} strokeWidth={2.6} />
              {u}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex items-center gap-3 border-t border-line px-5 py-3">
        <p className="min-w-0 flex-1 truncate text-[12px] text-ink-3" title={health.detail}>
          {health.detail ?? info.how}
        </p>
        {info.docs && <Button size="sm" variant="ghost" href={info.docs} external>Docs</Button>}
        {info.id === 'shopify'
          ? <Button size="sm" variant={state.connected ? 'secondary' : 'primary'} href="/app/settings?tab=store">{state.connected ? 'Manage' : 'Connect'}</Button>
          : <ConnectDialog info={info} state={state} canAdmin={admin} />}
      </div>
    </article>
  );
}
