import type { Tier } from './tiers';

/**
 * RFM scoring. Pure functions, no I/O.
 *
 * Scores are relative to THIS brand's own customers (quintiles), because a
 * Rs 2,000 order is big for one brand and small for another.
 *   R  recency   : days since last order, fewer is better
 *   F  frequency : number of orders. One-order customers are always F=1; repeat
 *                  buyers are ranked among themselves into F=2..5
 *   M  monetary  : total spend
 */
export interface RfmInput {
  key: string;
  /** Days since the most recent order. */
  recencyDays: number;
  /** Number of completed orders (>= 1). */
  frequency: number;
  /** Total spend after refunds. */
  monetary: number;
}

export interface RfmScore {
  r: number;
  f: number;
  m: number;
  tier: Tier;
  recencyDays: number;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Mid-rank percentile of `value` within sorted `sorted` (ascending), in [0,1).
 * Ties share the middle of their block so a tied group is not pushed to an edge.
 */
function percentile(sorted: number[], value: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < value) lo = mid + 1; else hi = mid;
  }
  const below = lo;
  let upper = lo;
  while (upper < sorted.length && sorted[upper] === value) upper++;
  return (below + (upper - below) / 2) / sorted.length;
}

/** Percentile in [0,1) -> quintile score 1..5. */
function toQuintile(p: number): number {
  return clamp(Math.floor(p * 5) + 1, 1, 5);
}

const asc = (a: number, b: number) => a - b;

/**
 * Map scores to a tier. Order matters: the most specific, highest-value
 * conditions are evaluated first. Every (r,f,m) combination lands in exactly
 * one tier, so nothing is left unclassified.
 */
export function classify(r: number, f: number, m: number, frequency: number): Tier {
  if (r <= 2 && f >= 4 && m >= 4) return 'cant_lose';
  if (r >= 4 && f >= 4) return 'champion';
  if (r <= 2 && f >= 3) return 'at_risk';
  if (r >= 3 && f >= 3) return 'loyal';
  if (r >= 3 && m >= 4) return 'big_spender';
  if (r >= 4 && frequency === 1) return 'new';
  if (r >= 3) return 'promising';
  if (r === 2) return 'hibernating';
  return 'lost';
}

export function computeRfm(customers: RfmInput[]): Map<string, RfmScore> {
  const out = new Map<string, RfmScore>();
  if (customers.length === 0) return out;

  // Recency: lower days = better, so rank on negated days.
  const recSorted = customers.map((c) => -c.recencyDays).sort(asc);
  const monSorted = customers.map((c) => c.monetary).sort(asc);
  const repeatFreq = customers.filter((c) => c.frequency >= 2).map((c) => c.frequency).sort(asc);

  for (const c of customers) {
    const r = toQuintile(percentile(recSorted, -c.recencyDays));
    const m = toQuintile(percentile(monSorted, c.monetary));
    let f = 1;
    if (c.frequency >= 2) {
      // Repeat buyers occupy F=2..5, ranked among themselves.
      f = clamp(Math.floor(percentile(repeatFreq, c.frequency) * 4) + 2, 2, 5);
    }
    out.set(c.key, { r, f, m, tier: classify(r, f, m, c.frequency), recencyDays: c.recencyDays });
  }
  return out;
}

/** Whole days between two dates, never negative. */
export function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / 86_400_000));
}
