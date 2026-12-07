import mongoose from 'mongoose';
import type { SegmentRule } from '@/models/Segment';
import { TIER_ORDER } from '@/lib/rfm/tiers';

/**
 * Turn segment rules into a Mongo filter over Customer. Unknown fields or
 * bad values are dropped rather than trusted, since rules come from forms
 * and from the agent. `now` is injectable for tests.
 */
const PATH: Record<string, string> = {
  orders: 'stats.ordersCount',
  spent: 'stats.totalSpent',
  aov: 'stats.aov',
  codOrders: 'stats.codOrders',
  rtoOrders: 'stats.rtoOrders',
  refundedOrders: 'stats.returnedOrders',
  discountedOrders: 'stats.discountedOrders',
};
const CMP = new Set(['eq', 'ne', 'gt', 'gte', 'lt', 'lte']);
const DAY = 86_400_000;

function one(rule: SegmentRule, now: Date): Record<string, unknown> | null {
  const n = Number(rule.value);
  const path = PATH[rule.field];
  if (path) {
    if (!CMP.has(rule.op) || rule.value === '' || !Number.isFinite(n)) return null;
    return { [path]: { [`$${rule.op}`]: n } };
  }
  if (rule.field === 'lastOrderDays' || rule.field === 'firstOrderDays') {
    if (rule.value === '' || !Number.isFinite(n) || n < 0) return null;
    const p = rule.field === 'lastOrderDays' ? 'stats.lastOrderAt' : 'stats.firstOrderAt';
    const cutoff = new Date(now.getTime() - n * DAY);
    // "within the last N days" = date >= cutoff; "more than N days" = date < cutoff.
    if (rule.op === 'lte') return { [p]: { $gte: cutoff } };
    if (rule.op === 'gte') return { [p]: { $lt: cutoff } };
    return null;
  }
  if (rule.field === 'tier') {
    const known = TIER_ORDER as string[];
    const list = (Array.isArray(rule.value) ? rule.value : [rule.value]).map(String).filter((t) => known.includes(t));
    if (!list.length) return null;
    return rule.op === 'ne' ? { 'rfm.tier': { $nin: list } } : { 'rfm.tier': { $in: list } };
  }
  if (rule.field === 'hasPhone' || rule.field === 'hasEmail') {
    const p = rule.field === 'hasPhone' ? 'phone' : 'email';
    const yes = rule.value === true || rule.value === 'true' || rule.value === 'yes';
    return yes ? { [p]: { $exists: true, $nin: [null, ''] } } : { $or: [{ [p]: { $exists: false } }, { [p]: { $in: [null, ''] } }] };
  }
  return null;
}

/** Only customers who have ordered are segmentable (that's who Customer holds). */
export function compileSegment(workspaceId: string, match: 'all' | 'any', rules: SegmentRule[], now = new Date()): Record<string, unknown> {
  const parts = rules.map((r) => one(r, now)).filter((x): x is Record<string, unknown> => x !== null);
  const base = { workspaceId: new mongoose.Types.ObjectId(workspaceId), 'stats.ordersCount': { $gte: 1 } };
  if (!parts.length) return base;
  return { ...base, [match === 'any' ? '$or' : '$and']: parts };
}

/** Plain-English summary, e.g. "spent at least ₹5,000 · no order for 60+ days". */
export function describeRules(rules: SegmentRule[], match: 'all' | 'any', labels: Record<string, string> = {}): string {
  const word = (r: SegmentRule) => {
    const v = Array.isArray(r.value) ? r.value.map((x) => labels[String(x)] ?? String(x)).join(' or ') : String(r.value);
    const f = r.field;
    if (f === 'tier') return r.op === 'ne' ? `not ${v}` : v;
    if (f === 'lastOrderDays') return r.op === 'lte' ? `ordered in the last ${v} days` : `no order for ${v}+ days`;
    if (f === 'firstOrderDays') return r.op === 'lte' ? `first ordered in the last ${v} days` : `customer for ${v}+ days`;
    if (f === 'hasPhone') return v === 'true' ? 'has a phone' : 'no phone';
    if (f === 'hasEmail') return v === 'true' ? 'has an email' : 'no email';
    const op = ({ gte: 'at least', lte: 'at most', eq: 'exactly', gt: 'more than', lt: 'less than', ne: 'not' } as Record<string, string>)[r.op] ?? r.op;
    const money = f === 'spent' || f === 'aov' ? '₹' : '';
    const name = ({ orders: 'orders', spent: 'spent', aov: 'AOV', codOrders: 'COD orders', rtoOrders: 'RTO orders', refundedOrders: 'refunds', discountedOrders: 'discounted orders' } as Record<string, string>)[f] ?? f;
    return `${name} ${op} ${money}${Number(v).toLocaleString('en-IN')}`;
  };
  return rules.map(word).join(match === 'any' ? ' or ' : ' · ') || 'Everyone who has ordered';
}
