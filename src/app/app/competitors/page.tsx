import Link from 'next/link';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import Competitor from '@/models/Competitor';
import CompetitorEvent from '@/models/CompetitorEvent';
import CompetitorAd from '@/models/CompetitorAd';
import CompetitorBrief from '@/models/CompetitorBrief';
import { aiAvailable } from '@/lib/ai/claude';
import { WINNER_DAYS } from '@/lib/competitors/adlibrary/parse';
import { AdCard } from './AdCard';
import { BriefCard } from './BriefCard';
import { SuggestedCompetitors } from './SuggestedCompetitors';
import { loadSuggestions } from './suggestions-data';
import { MetaPagePicker } from './MetaPagePicker';
import { toAdView } from './ads-data';
import { EVENT_KINDS, type EventKind } from '@/lib/competitors/diff';
import { formatCount, formatInr } from '@/lib/format';
import { Badge, Button, Card, EmptyState, LinkTabs, PageHeader, Pager, Status } from '@/components/ui/kit';
import { Hl } from '@/components/ui/story';
import { ActionButton } from '@/components/ui/forms';
import { AddCompetitor } from './CompetitorForms';
import { EVENT_META, EventList, type EventView } from './EventList';
import { checkNow, removeCompetitor } from './actions';

export const metadata = { title: 'Competitors' };
export const dynamic = 'force-dynamic';

const PAGE_SIZE = 40;
const ago = (d?: Date) => {
  if (!d) return 'not yet';
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60_000);
  if (m < 60) return `${Math.max(m, 1)} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};

export default async function CompetitorsPage({ searchParams }: { searchParams: Promise<{ kind?: string; c?: string; page?: string }> }) {
  const ctx = await requireWorkspace();
  const sp = await searchParams;
  const editable = canEdit(ctx.role);
  const kind = (EVENT_KINDS as string[]).includes(sp.kind ?? '') ? (sp.kind as EventKind) : undefined;
  const page = Math.max(1, Number(sp.page) || 1);

  const competitors = await Competitor.find({ workspaceId: ctx.ws }).select('-products').sort({ createdAt: 1 }).lean();
  const ids = competitors.map((c) => c._id);
  const onlyC = competitors.find((c) => String(c._id) === sp.c);
  const filter = { workspaceId: ctx.ws, ...(kind ? { kind } : {}), ...(onlyC ? { competitorId: onlyC._id } : { competitorId: { $in: ids } }) };
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const winnerBefore = new Date(Date.now() - WINNER_DAYS * 86_400_000);
  const [events, total, weekCounts, brief, aiReady, topWinners, adCounts] = await Promise.all([
    CompetitorEvent.find(filter).sort({ at: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
    CompetitorEvent.countDocuments(filter),
    CompetitorEvent.aggregate<{ _id: string; n: number }>([
      { $match: { workspaceId: ctx.ws, competitorId: { $in: ids }, at: { $gte: weekAgo } } },
      { $group: { _id: '$kind', n: { $sum: 1 } } },
    ]),
    CompetitorBrief.findOne({ workspaceId: ctx.ws }).sort({ createdAt: -1 }).lean(),
    aiAvailable(ctx.workspaceId),
    CompetitorAd.find({ workspaceId: ctx.ws, competitorId: { $in: ids }, active: true, startedAt: { $lte: winnerBefore } }).sort({ startedAt: 1, variants: -1 }).limit(40).lean(),
    CompetitorAd.aggregate<{ _id: unknown; active: number; winners: number }>([
      { $match: { workspaceId: ctx.ws, competitorId: { $in: ids }, active: true } },
      { $group: { _id: '$competitorId', active: { $sum: 1 }, winners: { $sum: { $cond: [{ $lte: ['$startedAt', winnerBefore] }, 1, 0] } } } },
    ]),
  ]);
  const sugg = await loadSuggestions(ctx.workspaceId, aiReady);
  const suggestions = <SuggestedCompetitors {...sugg} editable={editable} aiReady={aiReady} />;
  const adsBy = new Map(adCounts.map((a) => [String(a._id), a]));
  // Longest-running first, one card per creative idea: the same copy often runs as several ads.
  const seenCopy = new Set<string>();
  const winnerCards = topWinners.filter((a) => {
    const key = `${String(a.competitorId)}:${(a.body ?? a.title ?? a.adArchiveId).slice(0, 80).toLowerCase()}`;
    if (seenCopy.has(key)) return false;
    seenCopy.add(key);
    return true;
  }).slice(0, 4);
  const byId = new Map(competitors.map((c) => [String(c._id), c]));
  const week = Object.fromEntries(weekCounts.map((w) => [w._id, w.n])) as Partial<Record<EventKind, number>>;
  const weekTotal = weekCounts.reduce((s, w) => s + w.n, 0);

  const views: EventView[] = events.map((e) => {
    const c = byId.get(String(e.competitorId));
    return {
      id: String(e._id), kind: e.kind, title: e.title, image: e.image, before: e.before, after: e.after, change: e.change, handle: e.handle,
      at: new Date(e.at).toISOString(), competitorId: String(e.competitorId), competitorName: c?.name ?? 'Removed', domain: c?.domain ?? '',
    };
  });

  const qs = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { kind, c: onlyC ? String(onlyC._id) : undefined, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return `/app/competitors${s ? `?${s}` : ''}`;
  };

  if (!competitors.length) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader icon={G.Radar} title="Competitors" description="Their Meta ads, offers, prices, launches and stock-outs: ads read daily from the Meta Ad Library, catalogues every 6 hours." />
        <div className="rounded-xl bg-surface shadow-card ring-1 ring-line">
          <EmptyState
            icon={G.Radar}
            title="Track your first competitor"
            body="Add any Shopify brand you compete with. See every Meta ad they run and which ones are winning, get a weekly brief on their moves, and alerts when they cut a price, start a sale or launch. One click turns any of it into your own ad in Studio."
            action={editable ? <AddCompetitor /> : <p className="text-[12.5px] text-ink-3">Ask a workspace member to add one.</p>}
          />
        </div>
        {suggestions}
      </div>
    );
  }

  const drops = (week.price_drop ?? 0) + (week.sale_started ?? 0);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        icon={G.Radar}
        title="Competitors"
        description={
          weekTotal
            ? <>Across {competitors.length} competitor{competitors.length === 1 ? '' : 's'}, <Hl>{weekTotal}</Hl> changes this week{drops ? <>, including <Hl tone="bad">{drops}</Hl> price cuts or sales</> : ''}{week.new_product ? <> and <Hl tone="brand">{week.new_product}</Hl> launches</> : ''}.</>
            : <>Watching {competitors.length} competitor{competitors.length === 1 ? '' : 's'}. No catalogue changes in the last 7 days.</>
        }
        actions={editable ? <AddCompetitor /> : undefined}
      />

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {competitors.map((c) => {
          const s = c.stats;
          const id = String(c._id);
          return (
            <div key={id} className="flex flex-col rounded-xl bg-surface p-5 shadow-card ring-1 ring-line">
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-ink text-[14px] font-bold text-canvas">{c.name[0]?.toUpperCase()}</span>
                <div className="min-w-0 flex-1">
                  <Link href={`/app/competitors/${id}`} className="block truncate text-[14px] font-semibold hover:underline">{c.name}</Link>
                  <a href={`https://${c.domain}`} target="_blank" rel="noreferrer" className="block truncate text-[12px] text-ink-3 hover:text-ink">{c.domain}</a>
                </div>
                {c.status === 'ok' ? <Status tone="success">Checked {ago(c.lastCheckedAt)}</Status>
                  : c.status === 'pending' ? <Status tone="neutral" live>First check running</Status>
                    : <Status tone="danger">Check failed</Status>}
              </div>
              {s?.products ? (
                <dl className="mt-4 grid grid-cols-4 gap-2 text-[12px]">
                  <div><dt className="text-ink-3">Products</dt><dd className="num mt-0.5 text-[15px] font-semibold">{formatCount(s.products)}{c.truncated ? '+' : ''}</dd></div>
                  <div><dt className="text-ink-3">Avg price</dt><dd className="num mt-0.5 text-[15px] font-semibold">{formatInr(s.avgPrice)}</dd></div>
                  <div><dt className="text-ink-3">On sale</dt><dd className="num mt-0.5 text-[15px] font-semibold">{Math.round(s.onSaleShare * 100)}%</dd></div>
                  <div><dt className="text-ink-3">In stock</dt><dd className="num mt-0.5 text-[15px] font-semibold">{Math.round(s.inStockShare * 100)}%</dd></div>
                </dl>
              ) : (
                <p className="mt-4 text-[12.5px] text-ink-3">{c.status === 'error' ? 'No snapshot yet.' : 'Catalogue snapshot in progress. Refresh in a minute.'}</p>
              )}
              {c.status === 'error' && c.lastError && <p className="mt-3 rounded-lg bg-danger-bg px-3 py-2 text-[12px] text-danger">{c.lastError}</p>}
              <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
                <Button size="sm" href={`/app/competitors/${id}`}>Open</Button>
                {c.metaPageId
                  ? <Link href={`/app/competitors/${id}#ads`} className="rounded-md px-2 py-1 text-[12px] text-ink-2 hover:bg-surface-2 hover:text-ink">
                      <span className="num font-semibold text-ink">{adsBy.get(id)?.active ?? 0}</span> ads · <span className="num font-semibold text-ink">{adsBy.get(id)?.winners ?? 0}</span> winners
                    </Link>
                  : editable ? <MetaPagePicker id={id} name={c.name} /> : null}
                {editable && (
                  <span className="ml-auto flex gap-1.5">
                    <ActionButton action={checkNow.bind(null, id)} variant="ghost">Check now</ActionButton>
                    <ActionButton action={removeCompetitor.bind(null, id)} variant="ghost" confirm={`Stop tracking ${c.name}? Its change history is deleted too.`}>Remove</ActionButton>
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {suggestions}
      <BriefCard brief={brief} editable={editable} aiReady={aiReady} />

      {winnerCards.length > 0 && (
        <section>
          <div className="mb-3 flex items-baseline gap-3">
            <h2 className="font-display text-[16px] font-semibold tracking-[-0.01em]">Their winning ads</h2>
            <p className="text-[12.5px] text-ink-3">Running {WINNER_DAYS}+ days: nobody keeps paying for an ad that loses money.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {winnerCards.map((a) => <AdCard key={String(a._id)} ad={toAdView(a, { aiReady, competitorName: byId.get(String(a.competitorId))?.name })} canAct={editable} />)}
          </div>
        </section>
      )}

      <Card
        title="What changed"
        description={total ? `${formatCount(total)} change${total === 1 ? '' : 's'}${onlyC ? ` at ${onlyC.name}` : ''}` : undefined}
        pad={false}
        action={competitors.length > 1 ? (
          <div className="flex flex-wrap gap-1">
            <Link href={qs({ c: undefined, page: undefined })} className={`rounded-md px-2 py-1 text-[12px] ${!onlyC ? 'bg-surface-2 font-medium text-ink' : 'text-ink-3 hover:text-ink'}`}>All</Link>
            {competitors.map((c) => (
              <Link key={String(c._id)} href={qs({ c: String(c._id), page: undefined })} className={`rounded-md px-2 py-1 text-[12px] ${onlyC && String(onlyC._id) === String(c._id) ? 'bg-surface-2 font-medium text-ink' : 'text-ink-3 hover:text-ink'}`}>{c.name}</Link>
            ))}
          </div>
        ) : undefined}
      >
        <div className="px-5 pt-3">
          <LinkTabs
            active={kind ?? 'all'}
            items={[
              { id: 'all', label: 'All', href: qs({ kind: undefined, page: undefined }) },
              ...EVENT_KINDS.map((k) => ({ id: k, label: EVENT_META[k].label, href: qs({ kind: k, page: undefined }), count: week[k] })),
            ]}
          />
        </div>
        {views.length
          ? <EventList events={views} canCounter={editable} />
          : <p className="px-5 py-10 text-center text-[13px] text-ink-3">{kind ? `No “${EVENT_META[kind].label.toLowerCase()}” changes yet.` : 'No changes yet. The first check sets the baseline; changes show up from the next one.'}</p>}
        <Pager page={page} pageSize={PAGE_SIZE} total={total} hrefFor={(p) => qs({ page: String(p) })} />
      </Card>
      {weekTotal > 0 && <p className="-mt-5 text-[12px] text-ink-3">Tab counts are for the last 7 days. <Badge tone="neutral">Counter this</Badge> opens Studio with the move pre-filled.</p>}
    </div>
  );
}
