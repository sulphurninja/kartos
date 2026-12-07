/**
 * How strong a competitor's ad looks from the outside, 0–100. Meta does not
 * publish spend or results, so this uses what the Ad Library does show:
 * how long it has run (brands stop ads that lose money), how many versions
 * of it run (scaling a winner), and how many placements carry it.
 */
export type WinnerTier = 'legendary' | 'epic' | 'rare' | 'rising';

export function winnerScore(ad: { days: number; variants?: number; platforms?: string[]; active?: boolean }): number {
  const longevity = Math.min(60, (Math.max(0, ad.days) / 90) * 60);
  const scale = Math.min(25, Math.log2(Math.max(1, ad.variants ?? 1)) * 8);
  const reach = Math.min(15, (ad.platforms?.length ?? 0) * 4);
  return Math.round((ad.active === false ? 0.6 : 1) * (longevity + scale + reach));
}

export function winnerTier(score: number): WinnerTier {
  return score >= 80 ? 'legendary' : score >= 60 ? 'epic' : score >= 40 ? 'rare' : 'rising';
}
