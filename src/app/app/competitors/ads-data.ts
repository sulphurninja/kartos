import 'server-only';
import type { ICompetitorAd } from '@/models/CompetitorAd';
import { daysRunning, WINNER_DAYS } from '@/lib/competitors/adlibrary/parse';
import type { AdView } from './AdCard';

type AdRow = Pick<ICompetitorAd, 'adArchiveId' | 'active' | 'startedAt' | 'endedAt' | 'format' | 'variants' | 'platforms' | 'images' | 'videoPreview' | 'body' | 'title' | 'cta' | 'analysis' | 'analyzedAt' | 'analysisError'> & { _id: unknown; competitorId: unknown };

export function toAdView(ad: AdRow, opts: { aiReady: boolean; competitorName?: string; now?: Date }): AdView {
  const days = daysRunning(ad.startedAt, ad.endedAt ?? undefined, opts.now);
  const a = ad.analysis;
  return {
    id: String(ad._id),
    competitorId: String(ad.competitorId),
    competitorName: opts.competitorName,
    adArchiveId: ad.adArchiveId,
    active: ad.active,
    days,
    winner: ad.active && days >= WINNER_DAYS,
    startedAt: ad.startedAt?.toISOString(),
    endedAt: ad.endedAt?.toISOString(),
    format: ad.format,
    variants: ad.variants,
    platforms: ad.platforms,
    media: ad.videoPreview ?? ad.images[0],
    isVideo: ad.format === 'VIDEO' || !!ad.videoPreview,
    body: ad.body,
    title: ad.title,
    cta: ad.cta,
    analysis: a?.hook ? { hook: a.hook, angle: a.angle, offer: { kind: a.offer?.kind ?? 'none', text: a.offer?.text ?? null }, whyItWorks: a.whyItWorks, counterIdea: a.counterIdea, product: a.product ?? null, language: a.language } : undefined,
    analysisState: a?.hook ? 'done' : ad.analysisError ? 'error' : opts.aiReady ? 'pending' : 'no_ai',
  };
}
