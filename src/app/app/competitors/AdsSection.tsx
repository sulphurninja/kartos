/* eslint-disable @next/next/no-img-element */
import { ExternalLink } from 'lucide-react';
import mongoose from 'mongoose';
import CompetitorAd from '@/models/CompetitorAd';
import type { ICompetitor } from '@/models/Competitor';
import { aiAvailable } from '@/lib/ai/claude';
import { adLibraryAvailable } from '@/lib/competitors/adlibrary/browser';
import { libraryUrl, WINNER_DAYS } from '@/lib/competitors/adlibrary/parse';
import { formatCount } from '@/lib/format';
import { BarList, Bars, Button, Card, EmptyState, LinkTabs, Notice, StatGrid, Status, cx } from '@/components/ui/kit';
import { ActionButton } from '@/components/ui/forms';
import { IntegrationLogo } from '@/components/brand/IntegrationLogo';
import * as G from '@/components/brand/glyphs';
import { AdCard, ANGLE_LABEL } from './AdCard';
import { MetaPagePicker } from './MetaPagePicker';
import { checkAdsNow } from './actions';
import { toAdView } from './ads-data';

const DAY = 86_400_000;
export type AdsTab = 'winners' | 'new' | 'all' | 'stopped';
export const asAdsTab = (v?: string): AdsTab => (['new', 'all', 'stopped'] as const).find((t) => t === v) ?? 'winners';

const ago = (d?: Date) => {
  if (!d) return 'not yet';
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60_000);
  if (m < 60) return `${Math.max(m, 1)} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};

type C = Pick<ICompetitor, 'name' | 'metaPageId' | 'metaPageName' | 'metaPagePicture' | 'ads'> & { _id: mongoose.Types.ObjectId };

/** Meta ads for one competitor: winners, launches, offer tracker, angle mix. */
export async function AdsSection({ c, ws, workspaceId, tab, hrefFor, editable }: {
  c: C; ws: mongoose.Types.ObjectId; workspaceId: string; tab: AdsTab; hrefFor: (tab: AdsTab) => string; editable: boolean;
}) {
  const id = String(c._id);
  if (!c.metaPageId) {
    return (
      <Card title="Meta ads" className="scroll-mt-6">
        <EmptyState
          icon={G.Ads}
          title={`See every ad ${c.name} is running`}
          body="Pick their Facebook page once. Kartos then reads their active ads from Meta’s public Ad Library every day, flags the ones that have run 30+ days (the ones making them money), tracks their offers, and AI breaks down each new ad."
          action={editable ? <MetaPagePicker id={id} name={c.name} primary /> : undefined}
        />
        {!adLibraryAvailable() && <p className="-mt-4 pb-4 text-center text-[12px] text-warning-text">This server has no browser to read the Ad Library yet: install Chrome, or set BROWSER_WS_ENDPOINT.</p>}
      </Card>
    );
  }

  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * DAY);
  const winnerBefore = new Date(now.getTime() - WINNER_DAYS * DAY);
  const base = { workspaceId: ws, competitorId: c._id };
  const filter = tab === 'winners' ? { ...base, active: true, startedAt: { $lte: winnerBefore } }
    : tab === 'new' ? { ...base, startedAt: { $gte: weekAgo } }
      : tab === 'stopped' ? { ...base, active: false }
        : { ...base, active: true };
  const sort: Record<string, 1 | -1> = tab === 'winners' ? { startedAt: 1 } : tab === 'stopped' ? { endedAt: -1 } : { startedAt: -1 };

  const [rows, counts, aiReady, all] = await Promise.all([
    CompetitorAd.find(filter).sort(sort).limit(48).lean(),
    Promise.all([
      CompetitorAd.countDocuments({ ...base, active: true, startedAt: { $lte: winnerBefore } }),
      CompetitorAd.countDocuments({ ...base, startedAt: { $gte: weekAgo } }),
      CompetitorAd.countDocuments({ ...base, active: true }),
      CompetitorAd.countDocuments({ ...base, active: false }),
      CompetitorAd.countDocuments({ ...base, endedAt: { $gte: weekAgo } }),
    ]),
    aiAvailable(workspaceId),
    CompetitorAd.find(base).select('active startedAt endedAt lastSeenAt analysis.angle analysis.offer').lean(),
  ]);
  const [winners, launched, active, stopped, stoppedWeek] = counts;
  const views = rows.map((r) => toAdView(r, { aiReady, now }));

  // Offer tracker: every distinct offer across their ads, with when it ran.
  const offers = new Map<string, { text: string; kind: string; ads: number; from?: Date; to?: Date; running: boolean }>();
  for (const a of all) {
    const o = a.analysis?.offer;
    if (!o?.text || o.kind === 'none') continue;
    const key = o.text.toLowerCase().replace(/\s+/g, ' ').trim();
    const cur = offers.get(key) ?? { text: o.text, kind: o.kind, ads: 0, running: false };
    cur.ads++;
    if (a.startedAt && (!cur.from || a.startedAt < cur.from)) cur.from = a.startedAt;
    const end = a.active ? now : (a.endedAt ?? a.lastSeenAt);
    if (end && (!cur.to || end > cur.to)) cur.to = end;
    cur.running ||= a.active;
    offers.set(key, cur);
  }
  const offerList = [...offers.values()].sort((a, b) => Number(b.running) - Number(a.running) || b.ads - a.ads).slice(0, 12);
  // Deepest headline discount running in each of the last 12 weeks.
  const weeks = Array.from({ length: 12 }, (_, i) => {
    const end = new Date(now.getTime() - (11 - i) * 7 * DAY);
    const start = new Date(end.getTime() - 7 * DAY);
    const depth = all.reduce((m, a) => {
      const pct = a.analysis?.offer?.percent;
      if (pct == null || !a.startedAt || a.startedAt > end) return m;
      const until = a.active ? now : (a.endedAt ?? a.lastSeenAt);
      return until && until >= start ? Math.max(m, pct) : m;
    }, 0);
    return { label: end.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), depth };
  });
  const angles = new Map<string, number>();
  for (const a of all) if (a.active && a.analysis?.angle) angles.set(a.analysis.angle, (angles.get(a.analysis.angle) ?? 0) + 1);
  const analysedActive = [...angles.values()].reduce((s, n) => s + n, 0);
  const withOffer = all.filter((a) => a.active && a.analysis?.offer?.kind && a.analysis.offer.kind !== 'none').length;

  const st = c.ads;
  return (
    <section id="ads" className="flex scroll-mt-6 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {c.metaPagePicture
          ? <img src={c.metaPagePicture} alt="" referrerPolicy="no-referrer" className="size-9 rounded-full object-cover ring-1 ring-line" />
          : <IntegrationLogo id="meta" size={36} />}
        <div className="min-w-0">
          <h2 className="font-display text-[16px] font-semibold tracking-[-0.01em]">Meta ads</h2>
          <p className="text-[12.5px] text-ink-3">
            {c.metaPageName} · {st?.status === 'pending' ? 'first read running' : `read ${ago(st?.checkedAt)}`}
            {st?.activeTotal != null && !st.complete && ` · ${formatCount(st.activeTotal)} active, newest 150 tracked`}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {st?.status === 'error' ? <Status tone="danger">Last read failed</Status> : st?.status === 'pending' ? <Status tone="neutral" live>Reading</Status> : null}
          <Button size="sm" variant="ghost" href={libraryUrl({ pageId: c.metaPageId })} external icon={ExternalLink}>Ad Library</Button>
          {editable && <MetaPagePicker id={id} name={c.name} current={c.metaPageName} />}
          {editable && <ActionButton action={checkAdsNow.bind(null, id)}>Check ads now</ActionButton>}
        </div>
      </div>

      {st?.status === 'error' && st.error && <Notice tone="danger" title="The last Ad Library read failed">{st.error}</Notice>}
      {st?.aiError && <Notice tone="warning" title="Ads are waiting for analysis">{st.aiError}</Notice>}

      <StatGrid items={[
        { label: 'Active ads', value: formatCount(st?.activeTotal ?? active), hint: `${formatCount(active)} tracked` },
        { label: `Winners (${WINNER_DAYS}+ days)`, value: formatCount(winners), hint: active ? `${Math.round((winners / active) * 100)}% of ${formatCount(active)} tracked ads` : undefined },
        { label: 'Launched this week', value: formatCount(launched), hint: `${formatCount(stoppedWeek)} stopped` },
        { label: 'Running an offer', value: analysedActive ? `${Math.round((withOffer / analysedActive) * 100)}%` : '—', hint: analysedActive ? `of ${analysedActive} analysed ads` : aiReady ? 'Analysis runs after each read' : 'Connect AI to analyse' },
      ]} />

      <Card pad={false}>
        <div className="px-5 pt-3">
          <LinkTabs active={tab} items={[
            { id: 'winners', label: 'Winners', count: winners, href: hrefFor('winners') },
            { id: 'new', label: 'Launched this week', count: launched, href: hrefFor('new') },
            { id: 'all', label: 'All active', count: active, href: hrefFor('all') },
            { id: 'stopped', label: 'Stopped', count: stopped, href: hrefFor('stopped') },
          ]} />
        </div>
        {views.length ? (
          <div className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {views.map((v) => <AdCard key={v.id} ad={v} canAct={editable} />)}
          </div>
        ) : (
          <p className="px-5 py-10 text-center text-[13px] text-ink-3">
            {st?.status === 'pending' ? 'Reading their ads. Refresh in a minute.'
              : tab === 'winners' ? `None of their active ads has run ${WINNER_DAYS}+ days yet.`
                : tab === 'new' ? 'No ads started in the last 7 days.'
                  : tab === 'stopped' ? 'No ads have stopped since tracking began.' : 'No active ads right now.'}
          </p>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Offer tracker" description="Deepest headline discount in their running ads, by week">
          {offerList.length ? (
            <>
              <Bars data={weeks.map((w) => w.depth)} labels={weeks.map((w, i) => (i % 3 === 2 || i === 11 ? w.label : ''))} format={(v) => (v ? `${v}% off` : 'No % offer')} height={110} highlightLast />
              <ul className="mt-4 divide-y divide-line">
                {offerList.map((o) => (
                  <li key={o.text} className="flex items-center gap-3 py-2 text-[12.5px]">
                    <span className={cx('size-1.5 shrink-0 rounded-full', o.running ? 'bg-success' : 'bg-ink-4')} />
                    <span className="min-w-0 flex-1 truncate font-medium">{o.text}</span>
                    <span className="shrink-0 text-ink-3">{o.ads} ad{o.ads === 1 ? '' : 's'}</span>
                    <span className="w-[118px] shrink-0 text-right text-ink-3">
                      {o.from?.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – {o.running ? 'now' : o.to?.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[11.5px] text-ink-3">Weeks before tracking began only count ads that were still running when we started.</p>
            </>
          ) : <p className="py-6 text-center text-[13px] text-ink-3">{aiReady ? 'No offers found in their analysed ads yet.' : 'Connect AI to pull offers out of their ads.'}</p>}
        </Card>
        <Card title="What their ads lean on" description={analysedActive ? `Angle of ${analysedActive} analysed active ads` : undefined}>
          {analysedActive
            ? <BarList items={[...angles.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ label: ANGLE_LABEL[k] ?? k, value: n }))} format={(v) => `${v} ad${v === 1 ? '' : 's'}`} />
            : <p className="py-6 text-center text-[13px] text-ink-3">{aiReady ? 'Shows up once their ads are analysed.' : 'Connect AI to analyse their ads.'}</p>}
        </Card>
      </div>
    </section>
  );
}
