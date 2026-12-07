import mongoose from 'mongoose';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import { openaiAvailable } from '@/lib/ai/openai';
import { getSettings } from '@/lib/settings';
import { daysRunning } from '@/lib/competitors/adlibrary/parse';
import { winnerScore, winnerTier } from '@/lib/competitors/score';
import { offerWithoutCode } from '@/lib/studio/offer';
import Competitor from '@/models/Competitor';
import CompetitorAd from '@/models/CompetitorAd';
import Creative from '@/models/Creative';
import Product from '@/models/Product';
import Store from '@/models/Store';
import { Button, EmptyState, PageHeader } from '@/components/ui/kit';
import { RemixLab, type WinnerView } from './RemixLab';

export const metadata = { title: 'Remix Lab' };
export const dynamic = 'force-dynamic';

const WEEKLY_GOAL = 5;

export default async function RemixPage({ searchParams }: { searchParams: Promise<{ ad?: string }> }) {
  const ctx = await requireWorkspace();
  const sp = await searchParams;
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);

  const [competitors, ads, products, settings, store, week, total, recent, running, lastAttempt] = await Promise.all([
    Competitor.find({ workspaceId: ctx.ws }).select('name').lean(),
    CompetitorAd.find({ workspaceId: ctx.ws, active: true, $or: [{ 'images.0': { $exists: true } }, { videoPreview: { $exists: true } }] })
      .sort({ startedAt: 1 }).limit(200)
      .select('competitorId startedAt endedAt active format variants platforms images videoPreview body title analysis').lean(),
    Product.find({ workspaceId: ctx.ws, status: { $ne: 'archived' } }).sort({ updatedAtShopify: -1 }).limit(60).select('productId title image price').lean(),
    getSettings(ctx.workspaceId),
    Store.findOne({ workspaceId: ctx.ws, uninstalledAt: { $exists: false } }).select('name').lean(),
    Creative.countDocuments({ workspaceId: ctx.ws, source: /^cad:/, status: { $in: ['ready', 'approved'] }, createdAt: { $gte: weekAgo } }),
    Creative.countDocuments({ workspaceId: ctx.ws, source: /^cad:/, status: { $in: ['ready', 'approved'] } }),
    Creative.find({ workspaceId: ctx.ws, source: /^cad:/, status: { $in: ['ready', 'approved'] } }).sort({ createdAt: -1 }).limit(8).select('output productTitle source createdAt').lean(),
    Creative.findOne({ workspaceId: ctx.ws, source: /^cad:/, status: 'generating', createdAt: { $gte: new Date(now.getTime() - 15 * 60_000) } }).sort({ createdAt: -1 }).select('source format').lean(),
    Creative.findOne({ provider: 'openai', status: { $in: ['ready', 'approved', 'failed'] } }).sort({ updatedAt: -1 }).select('status error updatedAt').lean(),
  ]);

  // If the platform's last image job failed for credits in the last 6 hours, say so before anyone clicks.
  const blocked = lastAttempt?.status === 'failed' && /credits/i.test(lastAttempt.error ?? '') && now.getTime() - new Date(lastAttempt.updatedAt).getTime() < 6 * 3_600_000
    ? lastAttempt.error : undefined;
  const names = new Map(competitors.map((c) => [String(c._id), c.name]));
  const seen = new Set<string>();
  const toView = (a: (typeof ads)[number]): WinnerView => {
    const days = daysRunning(a.startedAt, a.endedAt ?? undefined, now);
    const score = winnerScore({ days, variants: a.variants, platforms: a.platforms, active: a.active });
    const an = a.analysis;
    return {
      id: String(a._id),
      competitorId: String(a.competitorId),
      competitorName: names.get(String(a.competitorId)) ?? 'Competitor',
      media: a.images[0] ?? a.videoPreview!,
      isVideo: a.format === 'VIDEO' || (!a.images[0] && !!a.videoPreview),
      days,
      variants: a.variants,
      platforms: a.platforms,
      score,
      tier: winnerTier(score),
      hook: an?.hook,
      angle: an?.angle,
      offer: an?.offer?.kind && an.offer.kind !== 'none' && an.offer.text ? offerWithoutCode(an.offer.text) : undefined,
      whyItWorks: an?.whyItWorks,
      copy: (a.title || a.body || '').slice(0, 220) || undefined,
    };
  };
  // One card per creative idea: the same copy often runs as several ads.
  let winners = ads.filter((a) => {
    const key = `${String(a.competitorId)}:${(a.body ?? a.title ?? String(a._id)).slice(0, 80).toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(toView).sort((a, b) => b.score - a.score).slice(0, 30);

  const wanted = sp.ad && mongoose.isValidObjectId(sp.ad) ? sp.ad : running?.source?.slice(4);
  if (wanted && !winners.some((w) => w.id === wanted)) {
    const extra = await CompetitorAd.findOne({ _id: wanted, workspaceId: ctx.ws }).lean();
    if (extra && (extra.images[0] || extra.videoPreview)) winners = [toView(extra), ...winners];
  }

  if (!winners.length) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader icon={G.Remix} title="Remix Lab" description="Turn your competitors’ winning Meta ads into yours in about a minute." />
        <div className="rounded-xl bg-surface shadow-card ring-1 ring-line">
          <EmptyState
            icon={G.Remix}
            title="No competitor ads to remix yet"
            body="Track a competitor and pick their Facebook page. Kartos reads their live ads from the Meta Ad Library, scores the winners, and they show up here ready to remix."
            action={<Button href="/app/competitors" variant="primary">Track a competitor</Button>}
          />
        </div>
      </div>
    );
  }

  return (
    <RemixLab
      winners={winners}
      products={products.map((p) => ({ id: p.productId, title: p.title, image: p.image ?? undefined, price: p.price }))}
      brand={settings.brand?.name || store?.name || undefined}
      stats={{ week, goal: WEEKLY_GOAL, total }}
      recent={recent.filter((r) => r.output?.urls?.[0]).map((r) => ({ id: String(r._id), url: r.output!.urls![0]!, productTitle: r.productTitle, adId: r.source?.slice(4) }))}
      initialAdId={wanted}
      resume={running ? { id: String(running._id), format: running.format ?? 'square' } : undefined}
      ready={openaiAvailable()}
      blocked={blocked}
      editable={canEdit(ctx.role)}
    />
  );
}
