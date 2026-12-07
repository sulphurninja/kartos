import mongoose, { type Types } from 'mongoose';
import { dbConnect } from '@/lib/db';
import Customer from '@/models/Customer';
import { TIER_ORDER, type Tier } from './tiers';

export interface TierSummary {
  tier: Tier;
  customers: number;
  revenue: number;
  /** Share of all customers, 0-100. */
  customerShare: number;
  /** Share of all revenue, 0-100. */
  revenueShare: number;
  avgRecencyDays: number;
  avgOrders: number;
}

export interface CustomerSummary {
  totalCustomers: number;
  totalRevenue: number;
  tiers: TierSummary[];
}

const ws = (id: string | Types.ObjectId) => new mongoose.Types.ObjectId(String(id));

/** Customers and revenue per tier for a workspace. One indexed aggregation. */
export async function getCustomerSummary(workspaceId: string | Types.ObjectId): Promise<CustomerSummary> {
  await dbConnect();
  const rows = await Customer.aggregate<{ _id: Tier; customers: number; revenue: number; rec: number; orders: number }>([
    { $match: { workspaceId: ws(workspaceId), 'rfm.tier': { $exists: true } } },
    {
      $group: {
        _id: '$rfm.tier',
        customers: { $sum: 1 },
        revenue: { $sum: '$stats.totalSpent' },
        rec: { $avg: '$rfm.recencyDays' },
        orders: { $avg: '$stats.ordersCount' },
      },
    },
  ]);

  const byTier = new Map(rows.map((r) => [r._id, r]));
  const totalCustomers = rows.reduce((n, r) => n + r.customers, 0);
  const totalRevenue = rows.reduce((n, r) => n + r.revenue, 0);

  const tiers = TIER_ORDER.map((tier) => {
    const r = byTier.get(tier);
    return {
      tier,
      customers: r?.customers ?? 0,
      revenue: r?.revenue ?? 0,
      customerShare: totalCustomers ? ((r?.customers ?? 0) / totalCustomers) * 100 : 0,
      revenueShare: totalRevenue ? ((r?.revenue ?? 0) / totalRevenue) * 100 : 0,
      avgRecencyDays: Math.round(r?.rec ?? 0),
      avgOrders: r?.orders ?? 0,
    };
  });

  return { totalCustomers, totalRevenue, tiers };
}

export interface TierCustomer {
  id: string;
  name?: string;
  phone?: string;
  email?: string;
  orders: number;
  spent: number;
  lastOrderAt?: Date;
  recencyDays?: number;
  codShare: number;
}

/** The most valuable customers in a tier, for the drill-down list. */
export async function getTierCustomers(workspaceId: string, tier: Tier, limit = 50): Promise<TierCustomer[]> {
  await dbConnect();
  const rows = await Customer.find({ workspaceId: ws(workspaceId), 'rfm.tier': tier })
    .sort({ 'stats.totalSpent': -1 })
    .limit(limit)
    .select('name phone email stats rfm')
    .lean();
  return rows.map((c) => ({
    id: String(c._id),
    name: c.name,
    phone: c.phone,
    email: c.email,
    orders: c.stats?.ordersCount ?? 0,
    spent: c.stats?.totalSpent ?? 0,
    lastOrderAt: c.stats?.lastOrderAt,
    recencyDays: c.rfm?.recencyDays,
    codShare: c.stats?.ordersCount ? (c.stats.codOrders ?? 0) / c.stats.ordersCount : 0,
  }));
}

/**
 * The single most valuable thing to act on, read off the tier summary. Ranks
 * slipping tiers by revenue at stake; falls back to nudging first-time
 * buyers toward a second order.
 */
export interface Insight {
  tier: Tier;
  headline: [string, string];
  detail: string;
  note: string;
}

export function topInsight(s: CustomerSummary): Insight | null {
  const t = (id: Tier) => s.tiers.find((x) => x.tier === id)!;
  const slipping = (['cant_lose', 'at_risk'] as Tier[]).map(t).filter((x) => x.customers > 0).sort((a, b) => b.revenue - a.revenue)[0];
  if (slipping) {
    return {
      tier: slipping.tier,
      headline: [`${slipping.customers.toLocaleString('en-IN')} of your best customers`, 'are going cold.'],
      detail: `Together they've spent ₹${Math.round(slipping.revenue).toLocaleString('en-IN')} with you, averaging ${slipping.avgOrders.toFixed(1)} orders each. Their last order was ${slipping.avgRecencyDays} days ago on average.`,
      note: 'start here',
    };
  }
  const fresh = t('new');
  if (fresh.customers > 0) {
    return {
      tier: 'new',
      headline: [`${fresh.customers.toLocaleString('en-IN')} first-time buyers`, 'need a second order.'],
      detail: 'The second purchase is where a customer becomes a habit. Time the nudge to when the first product runs out.',
      note: 'easy win',
    };
  }
  return null;
}
