import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Customer from '@/models/Customer';
import Order from '@/models/Order';
import { buildCohortTable, monthIndex, type CohortRow } from './cohorts';
import { dayKey } from './range';

/**
 * Analytics aggregations over Order and Customer. Each one is a single
 * indexed pipeline over (workspaceId, placedAt) with a bounded output.
 */
const oid = (id: string) => new mongoose.Types.ObjectId(id);
const NET = { $subtract: [{ $ifNull: ['$total', 0] }, { $ifNull: ['$refundedTotal', 0] }] };
const live = (ws: mongoose.Types.ObjectId, start: Date, end: Date) => ({ workspaceId: ws, placedAt: { $gte: start, $lt: end }, cancelledAt: null });

export interface Slice { key: string; orders: number; revenue: number }

/** Orders and net revenue grouped by an expression, largest first. */
async function groupBy(workspaceId: string, start: Date, end: Date, key: unknown, limit = 10, extraMatch: Record<string, unknown> = {}): Promise<Slice[]> {
  await dbConnect();
  return Order.aggregate<Slice>([
    { $match: { ...live(oid(workspaceId), start, end), ...extraMatch } },
    { $group: { _id: key, orders: { $sum: 1 }, revenue: { $sum: NET } } },
    { $sort: { revenue: -1 } },
    { $limit: limit },
    { $project: { _id: 0, key: { $ifNull: ['$_id', ''] }, orders: 1, revenue: 1 } },
  ]);
}

/** Revenue from customers on their first order vs those who had ordered before. */
export async function newVsReturning(workspaceId: string, start: Date, end: Date) {
  await dbConnect();
  const ws = oid(workspaceId);
  const rows = await Order.aggregate<{ _id: 'new' | 'returning'; orders: number; revenue: number }>([
    { $match: live(ws, start, end) },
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
    { $group: { _id: { $cond: [{ $lt: [{ $first: '$c.first' }, '$placedAt'] }, 'returning', 'new'] }, orders: { $sum: 1 }, revenue: { $sum: NET } } },
  ]);
  const get = (k: 'new' | 'returning') => rows.find((r) => r._id === k) ?? { orders: 0, revenue: 0 };
  return { new: get('new'), returning: get('returning') };
}

export const paymentSplit = (ws: string, s: Date, e: Date) => groupBy(ws, s, e, '$paymentMethod', 5);
export const checkoutProviders = (ws: string, s: Date, e: Date) => groupBy(ws, s, e, { $toLower: { $ifNull: ['$checkoutProvider', 'shopify'] } }, 8);
export const utmSources = (ws: string, s: Date, e: Date) => groupBy(ws, s, e, { $toLower: { $ifNull: ['$utm.source', ''] } }, 10);
export const utmMediums = (ws: string, s: Date, e: Date) => groupBy(ws, s, e, { $toLower: { $ifNull: ['$utm.medium', ''] } }, 8);
export const topCities = (ws: string, s: Date, e: Date) => groupBy(ws, s, e, { $ifNull: ['$shipping.city', ''] }, 10, { 'shipping.city': { $nin: [null, ''] } });
export const topPincodes = (ws: string, s: Date, e: Date) => groupBy(ws, s, e, '$shipping.pincode', 10, { 'shipping.pincode': { $nin: [null, ''] } });

export interface ProductRow { key: string; title: string; units: number; revenue: number; orders: number }

/** Best sellers by line-item revenue (qty x price) and units. */
export async function topProducts(workspaceId: string, start: Date, end: Date, limit = 10, sort: 'revenue' | 'units' = 'revenue'): Promise<ProductRow[]> {
  await dbConnect();
  return Order.aggregate<ProductRow>([
    { $match: { ...live(oid(workspaceId), start, end), 'lineItems.0': { $exists: true } } },
    { $unwind: '$lineItems' },
    {
      $group: {
        _id: { $ifNull: ['$lineItems.productId', '$lineItems.title'] },
        title: { $last: '$lineItems.title' },
        units: { $sum: { $ifNull: ['$lineItems.qty', 0] } },
        revenue: { $sum: { $multiply: [{ $ifNull: ['$lineItems.qty', 0] }, { $ifNull: ['$lineItems.price', 0] }] } },
        orders: { $sum: 1 },
      },
    },
    { $sort: { [sort]: -1 } },
    { $limit: limit },
    { $project: { _id: 0, key: { $toString: '$_id' }, title: 1, units: 1, revenue: 1, orders: 1 } },
  ]);
}

export interface DiscountRow { code: string; orders: number; revenue: number; discount: number }

export async function discountCodes(workspaceId: string, start: Date, end: Date, limit = 10): Promise<{ rows: DiscountRow[]; ordersWithCode: number }> {
  await dbConnect();
  const ws = oid(workspaceId);
  const [rows, total] = await Promise.all([
    Order.aggregate<DiscountRow>([
      { $match: { ...live(ws, start, end), 'discountCodes.0': { $exists: true } } },
      { $unwind: '$discountCodes' },
      { $group: { _id: { $toUpper: '$discountCodes' }, orders: { $sum: 1 }, revenue: { $sum: NET }, discount: { $sum: { $ifNull: ['$discountTotal', 0] } } } },
      { $sort: { orders: -1 } },
      { $limit: limit },
      { $project: { _id: 0, code: '$_id', orders: 1, revenue: 1, discount: 1 } },
    ]),
    Order.countDocuments({ ...live(ws, start, end), 'discountCodes.0': { $exists: true } }),
  ]);
  return { rows, ordersWithCode: total };
}

/**
 * Monthly cohort retention for the last `cohorts` months: of the customers
 * whose first order fell in month M, the share who ordered in M+1..M+6.
 * Distinct customer-months are collapsed before the customer lookup, so the
 * lookup runs once per customer, not once per order.
 */
export async function cohortRetention(workspaceId: string, tz: string, now = new Date(), cohorts = 12, maxOffset = 6): Promise<CohortRow[]> {
  await dbConnect();
  const ws = oid(workspaceId);
  const [y, m] = dayKey(now, tz).split('-').map(Number);
  const current = monthIndex(y!, m!);
  const firstCohort = current - (cohorts - 1);
  const windowStart = new Date(Date.UTC(Math.floor(firstCohort / 12), firstCohort % 12, 1) - 86_400_000); // a day early for TZ slack
  const mi = (date: string) => ({ $add: [{ $multiply: [{ $year: { date, timezone: tz } }, 12] }, { $subtract: [{ $month: { date, timezone: tz } }, 1] }] });

  const rows = await Order.aggregate<{ cohort: number; offset: number; customers: number }>([
    { $match: { workspaceId: ws, placedAt: { $gte: windowStart }, cancelledAt: null, customerKey: { $nin: [null, ''] } } },
    { $group: { _id: { k: '$customerKey', s: '$shop', m: mi('$placedAt') } } },
    { $group: { _id: { k: '$_id.k', s: '$_id.s' }, months: { $push: '$_id.m' } } },
    {
      $lookup: {
        from: 'customers',
        let: { k: '$_id.k', s: '$_id.s' },
        pipeline: [
          { $match: { $expr: { $and: [{ $eq: ['$workspaceId', ws] }, { $eq: ['$shop', '$$s'] }, { $eq: ['$customerKey', '$$k'] }] } } },
          { $project: { _id: 0, first: '$stats.firstOrderAt' } },
        ],
        as: 'c',
      },
    },
    { $set: { first: { $first: '$c.first' } } },
    { $match: { first: { $ne: null } } },
    { $set: { cohort: mi('$first') } },
    { $match: { cohort: { $gte: firstCohort } } },
    { $unwind: '$months' },
    { $set: { offset: { $subtract: ['$months', '$cohort'] } } },
    { $match: { offset: { $gte: 0, $lte: maxOffset } } },
    { $group: { _id: { cohort: '$cohort', offset: '$offset' }, customers: { $sum: 1 } } },
    { $project: { _id: 0, cohort: '$_id.cohort', offset: '$_id.offset', customers: 1 } },
  ], { allowDiskUse: true });

  const keys = Array.from({ length: cohorts }, (_, i) => firstCohort + i);
  return buildCohortTable(rows, keys, current, maxOffset).reverse();
}

/** How long repeat customers take between orders (all time). */
export async function repeatTiming(workspaceId: string) {
  await dbConnect();
  const bounds = [0, 15, 30, 45, 60, 90, 180, 365];
  const rows = await Customer.aggregate<{ _id: number | 'more'; customers: number }>([
    { $match: { workspaceId: oid(workspaceId), 'stats.ordersCount': { $gte: 2 }, 'stats.avgGapDays': { $ne: null } } },
    { $bucket: { groupBy: '$stats.avgGapDays', boundaries: bounds, default: 'more', output: { customers: { $sum: 1 } } } },
  ]);
  const label = (i: number) => (i < bounds.length - 1 ? `${bounds[i]}–${bounds[i + 1]} days` : '365+ days');
  return [...bounds.slice(0, -1).map((b, i) => ({ label: label(i), customers: rows.find((r) => r._id === b)?.customers ?? 0 })), { label: label(bounds.length - 1), customers: rows.find((r) => r._id === 'more')?.customers ?? 0 }];
}
