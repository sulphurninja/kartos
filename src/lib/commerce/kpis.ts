import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Order from '@/models/Order';

export interface PeriodKpis {
  revenue: number;
  orders: number;
  aov: number;
  /** Share of orders placed by people who had ordered before, 0-1. */
  repeatRate: number;
  /** Share of orders paid cash on delivery, 0-1. */
  codShare: number;
}

export interface KpiComparison {
  days: number;
  current: PeriodKpis;
  previous: PeriodKpis;
}

export const EMPTY_KPIS: PeriodKpis = { revenue: 0, orders: 0, aov: 0, repeatRate: 0, codShare: 0 };

type Row = { _id: 'current' | 'previous'; revenue: number; orders: number; repeat: number; cod: number };

/**
 * Revenue (net of refunds), orders, AOV, repeat rate and COD share for
 * [start, end) against [prevStart, start). Cancelled orders are excluded.
 * "Repeat" means the customer's first-ever order is older than this order.
 * One aggregation over the indexed (workspaceId, placedAt) range.
 */
export async function compareKpis(workspaceId: string, start: Date, end: Date, prevStart?: Date): Promise<KpiComparison> {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const len = end.getTime() - start.getTime();
  const from = prevStart ?? new Date(start.getTime() - len);

  const rows = await Order.aggregate<Row>([
    { $match: { workspaceId: ws, placedAt: { $gte: from, $lt: end }, cancelledAt: null } },
    {
      $lookup: {
        from: 'customers',
        let: { k: '$customerKey', s: '$shop' },
        pipeline: [
          { $match: { $expr: { $and: [{ $eq: ['$workspaceId', ws] }, { $eq: ['$shop', '$$s'] }, { $eq: ['$customerKey', '$$k'] }] } } },
          { $project: { _id: 0, first: '$stats.firstOrderAt' } },
        ],
        as: 'c',
      },
    },
    {
      $group: {
        _id: { $cond: [{ $gte: ['$placedAt', start] }, 'current', 'previous'] },
        revenue: { $sum: { $subtract: [{ $ifNull: ['$total', 0] }, { $ifNull: ['$refundedTotal', 0] }] } },
        orders: { $sum: 1 },
        repeat: { $sum: { $cond: [{ $lt: [{ $first: '$c.first' }, '$placedAt'] }, 1, 0] } },
        cod: { $sum: { $cond: [{ $eq: ['$paymentMethod', 'cod'] }, 1, 0] } },
      },
    },
  ]);

  return {
    days: Math.round(len / 86_400_000),
    current: toKpis(rows.find((r) => r._id === 'current')),
    previous: toKpis(rows.find((r) => r._id === 'previous')),
  };
}

function toKpis(r?: Row): PeriodKpis {
  return r && r.orders
    ? { revenue: r.revenue, orders: r.orders, aov: r.revenue / r.orders, repeatRate: r.repeat / r.orders, codShare: r.cod / r.orders }
    : EMPTY_KPIS;
}

/** Headline numbers for the last `days` (rolling) vs the `days` before that. */
export async function getKpis(workspaceId: string, days = 30, now = new Date()): Promise<KpiComparison> {
  const start = new Date(now.getTime() - days * 86_400_000);
  return compareKpis(workspaceId, start, now);
}

/** Percent change, or null when there is no baseline to compare against. */
export function change(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / previous) * 100;
}
