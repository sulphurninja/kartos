/**
 * Price positioning: match each of our products to comparable competitor
 * products, by product type first, else by title-token overlap. Pure.
 */

const STOP = new Set(['the', 'and', 'for', 'with', 'of', 'a', 'an', 'in', 'ml', 'g', 'gm', 'kg', 'pack', 'combo', 'new', 'by', 'to', 'x']);

export function tokens(title: string): Set<string> {
  return new Set(
    title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
      .filter((t) => t.length > 1 && !STOP.has(t) && !/^\d+$/.test(t)),
  );
}

/** Jaccard overlap of title tokens, 0–1. */
export function overlap(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
}

export interface Ours { id: string; title: string; productType?: string; price: number }
export interface Theirs { id: string; title: string; productType?: string; minPrice: number; compareAt?: number; available: boolean; handle: string }

export interface Positioning {
  ours: Ours;
  matches: Array<Theirs & { score: number; by: 'type' | 'title' }>;
  theirMedian: number | null;
  /** Our price vs their median: +0.2 = we are 20% more expensive. */
  gap: number | null;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export function positionCatalog(ours: Ours[], theirs: Theirs[], opts: { minScore?: number; perProduct?: number } = {}): Positioning[] {
  const minScore = opts.minScore ?? 0.2;
  const per = opts.perProduct ?? 5;
  const byType = new Map<string, Theirs[]>();
  for (const t of theirs) {
    const k = t.productType?.trim().toLowerCase();
    if (k) { const l = byType.get(k) ?? []; l.push(t); byType.set(k, l); }
  }
  return ours.map((o) => {
    const typeKey = o.productType?.trim().toLowerCase();
    const sameType = typeKey ? byType.get(typeKey) ?? [] : [];
    let matches: Positioning['matches'];
    if (sameType.length) {
      // Within the same type, still rank by title similarity.
      matches = sameType.map((t) => ({ ...t, score: overlap(o.title, t.title), by: 'type' as const }))
        .sort((a, b) => b.score - a.score).slice(0, per);
    } else {
      matches = theirs.map((t) => ({ ...t, score: overlap(o.title, t.title), by: 'title' as const }))
        .filter((m) => m.score >= minScore).sort((a, b) => b.score - a.score).slice(0, per);
    }
    const theirMedian = median(matches.map((m) => m.minPrice).filter((p) => p > 0));
    return { ours: o, matches, theirMedian, gap: theirMedian && o.price > 0 ? (o.price - theirMedian) / theirMedian : null };
  });
}
