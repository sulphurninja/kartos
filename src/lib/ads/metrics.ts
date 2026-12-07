/**
 * Pure ads maths: Meta action parsing, range summaries, blended ROAS (MER)
 * and creative fatigue. No I/O, so it is unit-tested and safe anywhere.
 */

export interface MetaAction { action_type: string; value: string | number }

/**
 * Meta reports the same purchase under several action types. Take the first
 * one present in priority order instead of summing, or purchases double count.
 */
const PURCHASE_TYPES = ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase', 'onsite_web_purchase'];
const CART_TYPES = ['omni_add_to_cart', 'add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart'];

export function pickAction(actions: MetaAction[] | undefined, types: string[] = PURCHASE_TYPES): number {
  if (!actions?.length) return 0;
  for (const t of types) {
    const hit = actions.find((a) => a.action_type === t);
    if (hit) { const n = Number(hit.value); return Number.isFinite(n) ? n : 0; }
  }
  return 0;
}
export const purchasesFrom = (a?: MetaAction[]) => pickAction(a, PURCHASE_TYPES);
export const addToCartsFrom = (a?: MetaAction[]) => pickAction(a, CART_TYPES);

export interface DailyAdRow {
  date: string; // YYYY-MM-DD in the ad account's timezone
  adId: string;
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
  linkClicks: number;
  purchases: number;
  purchaseValue: number;
}

export interface Totals {
  spend: number; impressions: number; reach: number; clicks: number; linkClicks: number; purchases: number; purchaseValue: number;
}

export const ZERO: Totals = { spend: 0, impressions: 0, reach: 0, clicks: 0, linkClicks: 0, purchases: 0, purchaseValue: 0 };

export function sumRows(rows: Array<Partial<Totals>>): Totals {
  const t = { ...ZERO };
  for (const r of rows) {
    t.spend += r.spend ?? 0;
    t.impressions += r.impressions ?? 0;
    t.reach += r.reach ?? 0;
    t.clicks += r.clicks ?? 0;
    t.linkClicks += r.linkClicks ?? 0;
    t.purchases += r.purchases ?? 0;
    t.purchaseValue += r.purchaseValue ?? 0;
  }
  return t;
}

const div = (a: number, b: number): number | null => (b > 0 ? a / b : null);

/** Ratios for a set of totals. Null where the denominator is zero, never a fake 0. */
export function ratios(t: Totals) {
  return {
    roas: div(t.purchaseValue, t.spend),
    cpa: div(t.spend, t.purchases),
    /** Link CTR (link clicks / impressions), what Meta shows as "CTR (link)". */
    ctr: div(t.linkClicks || t.clicks, t.impressions),
    cpm: t.impressions > 0 ? (t.spend / t.impressions) * 1000 : null,
    cpc: div(t.spend, t.linkClicks || t.clicks),
  };
}

export interface Blended {
  spend: number;
  metaRevenue: number;
  shopifyRevenue: number;
  /** Meta-reported revenue / spend. */
  metaRoas: number | null;
  /** Marketing efficiency ratio: all Shopify revenue / ad spend. */
  mer: number | null;
  /** Meta-reported revenue / Shopify revenue. Above 1 means Meta claims more than the store took. */
  claimShare: number | null;
  /** Spend / Shopify orders: a blended cost per order. */
  blendedCpa: number | null;
}

/**
 * Blended ROAS (MER): what the store actually took per rupee of ads. Meta
 * over-attributes (view-through, modelled conversions, COD orders that never
 * deliver), so this is the honest number to steer by.
 */
export function blended(input: { spend: number; metaRevenue: number; shopifyRevenue: number; shopifyOrders: number }): Blended {
  return {
    spend: input.spend,
    metaRevenue: input.metaRevenue,
    shopifyRevenue: input.shopifyRevenue,
    metaRoas: div(input.metaRevenue, input.spend),
    mer: div(input.shopifyRevenue, input.spend),
    claimShare: div(input.metaRevenue, input.shopifyRevenue),
    blendedCpa: div(input.spend, input.shopifyOrders),
  };
}

/* ── Creative fatigue ─────────────────────────────────────────── */

export interface FatigueOptions {
  /** Frequency at or above which people have seen the ad too often. */
  frequencyThreshold: number;
  /** Fractional CTR drop vs the first days that counts as fatigue. */
  ctrDrop: number;
  /** Days in the baseline and recent windows. */
  windowDays: number;
  /** Minimum impressions in each window for the CTRs to mean anything. */
  minImpressions: number;
}

export const FATIGUE_DEFAULTS: FatigueOptions = { frequencyThreshold: 3, ctrDrop: 0.25, windowDays: 3, minImpressions: 1000 };

export interface FatigueResult {
  adId: string;
  fatigued: boolean;
  baselineCtr: number | null;
  recentCtr: number | null;
  /** Fractional drop, e.g. 0.4 = CTR fell 40%. */
  drop: number | null;
  frequency: number | null;
  frequencyRising: boolean;
  reason?: string;
}

const ctrOf = (rows: DailyAdRow[]) => {
  const imp = rows.reduce((s, r) => s + r.impressions, 0);
  const clk = rows.reduce((s, r) => s + (r.linkClicks || r.clicks), 0);
  return { imp, ctr: imp > 0 ? clk / imp : null };
};
const freqOf = (rows: DailyAdRow[]) => {
  const imp = rows.reduce((s, r) => s + r.impressions, 0);
  const reach = rows.reduce((s, r) => s + r.reach, 0);
  return reach > 0 ? imp / reach : null;
};

/**
 * Flag an ad as fatigued when its audience has seen it about 3+ times and
 * its CTR has fallen at least 25% from its first days. `periodFrequency`
 * is Meta's de-duplicated frequency over the whole period (daily reach can't
 * be summed); without it, the summed daily estimate is used, which is a
 * lower bound and so errs towards not flagging.
 */
export function detectFatigue(rows: DailyAdRow[], periodFrequency?: number | null, opts: Partial<FatigueOptions> = {}): FatigueResult {
  const o = { ...FATIGUE_DEFAULTS, ...opts };
  const adId = rows[0]?.adId ?? '';
  const active = rows.filter((r) => r.impressions > 0).sort((a, b) => a.date.localeCompare(b.date));
  const empty: FatigueResult = { adId, fatigued: false, baselineCtr: null, recentCtr: null, drop: null, frequency: periodFrequency ?? null, frequencyRising: false };
  if (active.length < o.windowDays * 2) return { ...empty, reason: 'Not enough days yet' };

  const first = active.slice(0, o.windowDays);
  const last = active.slice(-o.windowDays);
  const base = ctrOf(first);
  const recent = ctrOf(last);
  const firstFreq = freqOf(first);
  const lastFreq = freqOf(last);
  const frequency = periodFrequency ?? freqOf(active);
  const frequencyRising = firstFreq != null && lastFreq != null && lastFreq > firstFreq;
  const result: FatigueResult = { ...empty, baselineCtr: base.ctr, recentCtr: recent.ctr, frequency, frequencyRising };

  if (base.imp < o.minImpressions || recent.imp < o.minImpressions || !base.ctr || recent.ctr == null) {
    return { ...result, reason: 'Too few impressions to judge' };
  }
  const drop = (base.ctr - recent.ctr) / base.ctr;
  result.drop = drop;
  const tired = frequency != null && frequency >= o.frequencyThreshold;
  if (tired && drop >= o.ctrDrop) {
    return { ...result, fatigued: true, reason: `Seen ${frequency.toFixed(1)}× on average; CTR down ${Math.round(drop * 100)}% from its first ${o.windowDays} days` };
  }
  return result;
}

/* ── Dates ────────────────────────────────────────────────────── */

const IST_OFFSET_MS = 330 * 60_000;

/** YYYY-MM-DD for a moment, in India time. */
export function istDate(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The last `days` calendar days ending today (IST), oldest first. */
export function lastDays(days: number, now = new Date()): string[] {
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i--) out.push(istDate(new Date(now.getTime() - i * 86_400_000)));
  return out;
}

/** UTC instant at which an IST calendar day starts. */
export function istDayStart(date: string): Date {
  return new Date(new Date(`${date}T00:00:00.000Z`).getTime() - IST_OFFSET_MS);
}
