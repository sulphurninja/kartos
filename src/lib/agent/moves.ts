/**
 * Agent moves: proposals derived purely from the workspace's own data.
 * Pure (no I/O) so it is unit-tested; facts are gathered in ./facts and
 * approved moves are carried out in ./execute.
 *
 * Every move says what it noticed with real numbers (`why`), what it should
 * be worth (`impact`, always labelled as an estimate with its assumption),
 * and one concrete action. Ids are stable per situation so a decision
 * (approve / dismiss) sticks until the situation changes.
 */
import type { SegmentRule } from '@/models/Segment';

export type MoveArea = 'acquire' | 'convert' | 'engage' | 'retain';
export type PresetKey = 'cart_recovery' | 'cod_confirmation' | 'review_request' | 'second_order' | 'winback' | 'replenishment' | 'welcome';

export type MoveAction =
  | { kind: 'install_preset'; preset: PresetKey; label: string }
  | { kind: 'create_segment'; name: string; match: 'all' | 'any'; rules: SegmentRule[]; label: string; thenCampaign?: boolean }
  | { kind: 'block_pincodes'; pincodes: string[]; label: string }
  | { kind: 'navigate'; href: string; label: string };

export interface Move {
  id: string;
  area: MoveArea;
  title: string;
  /** What the agent noticed, with real numbers. */
  why: string;
  /** Expected impact in words, e.g. "≈ ₹42,000 / month (est.)". */
  impact?: string;
  /** Rupee value used for ranking. 0 when not estimable. */
  impactValue: number;
  action: MoveAction;
}

export interface MoveFacts {
  /** Customers per tier and their lifetime spend. */
  tiers: Partial<Record<string, { customers: number; revenue: number }>>;
  /** Status of each installed preset journey. */
  presets: Partial<Record<PresetKey, 'active' | 'draft' | 'paused'>>;
  /** Abandoned carts in the last 30 days. */
  abandoned30d: { count: number; value: number };
  /** Orders in the last 30 days. */
  orders30d: { orders: number; codOrders: number; aov: number };
  /** COD RTO rate over the last 90 days (0-1), and how many COD orders it is based on. */
  codRto90d: { codOrders: number; rto: number };
  rtoCost: number;
  /** Pincodes with a high COD RTO rate in the last 90 days, not yet blocked. */
  riskyPincodes: Array<{ pincode: string; codOrders: number; rto: number }>;
  /** Slipping customers (at risk / can't lose) who spent at least `threshold`. */
  slippingHighSpenders: { count: number; spent: number; threshold: number };
  /** Names of saved segments, to avoid proposing a duplicate. */
  segmentNames: string[];
  /** Competitor price drops in the last 7 days that match one of our products. */
  competitorDrops: Array<{ id: string; competitor: string; title: string; before?: number; after?: number; ourProduct: string; ourPrice: number }>;
  /** Ads whose click-through has fallen sharply (only when ad data exists). */
  fatiguedAds: Array<{ id: string; name: string; ctrNow: number; ctrBefore: number; spend: number }>;
}

const n = (x: number) => Math.round(x).toLocaleString('en-IN');
const inr = (x: number) => `₹${n(x)}`;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const live = (s?: string) => s === 'active';

export const MIN_PINCODE_COD_ORDERS = 5;
export const RISKY_PINCODE_RTO_RATE = 0.3;

export function buildMoves(f: MoveFacts): Move[] {
  const out: Move[] = [];
  const tier = (t: string) => f.tiers[t] ?? { customers: 0, revenue: 0 };
  const aov = f.orders30d.aov;

  // 1. Abandoned carts with no recovery journey.
  if (f.abandoned30d.count >= 3 && !live(f.presets.cart_recovery)) {
    const est = f.abandoned30d.value * 0.08;
    out.push({
      id: 'preset:cart_recovery',
      area: 'convert',
      title: `Recover abandoned carts on WhatsApp`,
      why: `${n(f.abandoned30d.count)} carts worth ${inr(f.abandoned30d.value)} were abandoned in the last 30 days, and no cart recovery journey is running.`,
      impact: `≈ ${inr(est)} / month (est. at 8% recovered)`,
      impactValue: est,
      action: { kind: 'install_preset', preset: 'cart_recovery', label: 'Set up cart recovery' },
    });
  }

  // 2. High COD share with no confirmation journey.
  const codShare = f.orders30d.orders ? f.orders30d.codOrders / f.orders30d.orders : 0;
  if (f.orders30d.orders >= 20 && codShare >= 0.3 && !live(f.presets.cod_confirmation)) {
    const rtoRate = f.codRto90d.codOrders >= 20 ? f.codRto90d.rto / f.codRto90d.codOrders : 0;
    // Confirmation typically prevents about a fifth of RTOs; only claim it when we know the RTO rate.
    const est = rtoRate ? f.orders30d.codOrders * rtoRate * 0.2 * f.rtoCost : 0;
    out.push({
      id: 'preset:cod_confirmation',
      area: 'convert',
      title: 'Confirm cash-on-delivery orders before shipping',
      why: `${pct(codShare)} of your ${n(f.orders30d.orders)} orders in the last 30 days were COD${rtoRate ? `, and ${pct(rtoRate)} of COD orders came back as RTO over 90 days` : ''}. No COD confirmation journey is running.`,
      impact: est ? `≈ ${inr(est)} / month in RTO cost saved (est. 20% fewer RTOs)` : undefined,
      impactValue: est,
      action: { kind: 'install_preset', preset: 'cod_confirmation', label: 'Set up COD confirmation' },
    });
  }

  // 3. Risky pincodes not blocked.
  if (f.riskyPincodes.length) {
    const top = [...f.riskyPincodes].sort((a, b) => b.rto - a.rto).slice(0, 50);
    const rto = top.reduce((s, p) => s + p.rto, 0);
    const orders = top.reduce((s, p) => s + p.codOrders, 0);
    const est = (rto / 3) * f.rtoCost; // 90 days -> per month
    out.push({
      id: 'block:risky_pincodes',
      area: 'convert',
      title: `Block COD for ${n(top.length)} high-RTO pincode${top.length === 1 ? '' : 's'}`,
      why: `In the last 90 days, ${n(rto)} of ${n(orders)} COD orders to these pincodes came back (${pct(rto / Math.max(orders, 1))}). Worst: ${top.slice(0, 3).map((p) => `${p.pincode} (${n(p.rto)}/${n(p.codOrders)})`).join(', ')}.`,
      impact: `≈ ${inr(est)} / month in RTO cost avoided (est.)`,
      impactValue: est,
      action: { kind: 'block_pincodes', pincodes: top.map((p) => p.pincode), label: 'Block these pincodes' },
    });
  }

  // 4. Slipping high spenders: a segment and a campaign.
  const segName = 'At-risk high spenders';
  if (f.slippingHighSpenders.count >= 5 && !f.segmentNames.includes(segName)) {
    const s = f.slippingHighSpenders;
    const est = s.count * 0.1 * (s.spent / s.count / 3);
    out.push({
      id: 'segment:at_risk_high_spenders',
      area: 'retain',
      title: `Win back ${n(s.count)} high spenders who have gone quiet`,
      why: `${n(s.count)} customers who each spent ${inr(s.threshold)} or more (${inr(s.spent)} together) are now at risk or cold.`,
      impact: `≈ ${inr(est)} (est. 10% return with one order)`,
      impactValue: est,
      action: {
        kind: 'create_segment', name: segName, match: 'all', thenCampaign: true, label: 'Create segment and campaign',
        rules: [{ field: 'tier', op: 'in', value: ['at_risk', 'cant_lose'] }, { field: 'spent', op: 'gte', value: s.threshold }],
      },
    });
  }

  // 5. First-time buyers with no second-order journey.
  const fresh = tier('new');
  if (fresh.customers >= 10 && !live(f.presets.second_order)) {
    const est = fresh.customers * 0.05 * aov;
    out.push({
      id: 'preset:second_order',
      area: 'engage',
      title: `Nudge ${n(fresh.customers)} first-time buyers to a second order`,
      why: `${n(fresh.customers)} customers bought once, recently. No second-order journey is running.`,
      impact: aov ? `≈ ${inr(est)} (est. 5% reorder at your ${inr(aov)} AOV)` : undefined,
      impactValue: est,
      action: { kind: 'install_preset', preset: 'second_order', label: 'Set up second-order journey' },
    });
  }

  // 6. Champions with no review/referral ask.
  const champs = tier('champion');
  if (champs.customers >= 5 && !live(f.presets.review_request)) {
    out.push({
      id: 'preset:review_request',
      area: 'engage',
      title: `Ask your ${n(champs.customers)} Champions for reviews`,
      why: `Champions have spent ${inr(champs.revenue)} with you and buy without discounts. No review request journey is running.`,
      impactValue: 0,
      action: { kind: 'install_preset', preset: 'review_request', label: 'Set up review requests' },
    });
  }

  // 7. Lapsed customers with no win-back journey.
  const lapsed = tier('hibernating').customers + tier('lost').customers;
  if (lapsed >= 20 && !live(f.presets.winback)) {
    const est = lapsed * 0.02 * aov;
    out.push({
      id: 'preset:winback',
      area: 'retain',
      title: `Start a win-back journey for ${n(lapsed)} lapsed customers`,
      why: `${n(lapsed)} customers are hibernating or lost, and no win-back journey is running.`,
      impact: aov ? `≈ ${inr(est)} (est. 2% come back)` : undefined,
      impactValue: est,
      action: { kind: 'install_preset', preset: 'winback', label: 'Set up win-back' },
    });
  }

  // 8. Competitor price drops on products we sell.
  for (const d of f.competitorDrops.slice(0, 2)) {
    const drop = d.before && d.after ? (d.before - d.after) / d.before : 0;
    out.push({
      id: `competitor:${d.id}`,
      area: 'acquire',
      title: `${d.competitor} cut the price of “${d.title}”`,
      why: `${d.before && d.after ? `${inr(d.before)} → ${inr(d.after)} (${pct(drop)} off). ` : ''}It looks like your “${d.ourProduct}” at ${inr(d.ourPrice)}.`,
      impactValue: 0,
      action: { kind: 'navigate', href: '/app/competitors', label: 'Review in Competitors' },
    });
  }

  // 9. Fatigued ads.
  for (const a of f.fatiguedAds.slice(0, 2)) {
    out.push({
      id: `fatigue:${a.id}`,
      area: 'acquire',
      title: `Refresh the creative for “${a.name}”`,
      why: `Click-through fell from ${(a.ctrBefore * 100).toFixed(2)}% to ${(a.ctrNow * 100).toFixed(2)}% while spending ${inr(a.spend)}.`,
      impactValue: 0,
      action: { kind: 'navigate', href: '/app/studio', label: 'Make new creatives' },
    });
  }

  return out.sort((a, b) => b.impactValue - a.impactValue);
}

export const AREA_LABEL: Record<MoveArea, string> = { acquire: 'Acquire', convert: 'Convert', engage: 'Engage', retain: 'Retain' };
