import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Customer from '@/models/Customer';
import Order from '@/models/Order';
import { dayKeys, fillSeries } from './range';

/**
 * Refunds and RTO, from Order. "Shipped" excludes cancelled orders, since
 * those never left the warehouse. RTO is set by logistics sync or tags.
 */
const oid = (id: string) => new mongoose.Types.ObjectId(id);
const REFUNDED = { $cond: [{ $gt: [{ $ifNull: ['$refundedTotal', 0] }, 0] }, 1, 0] };
const RTO = { $cond: [{ $eq: ['$rto', true] }, 1, 0] };
const COD = { $cond: [{ $eq: ['$paymentMethod', 'cod'] }, 1, 0] };

export interface ReturnSlice { key: string; orders: number; refunded: number; rto: number; refundValue: number; rtoValue: number }

const SLICE = {
  orders: { $sum: 1 },
  refunded: { $sum: REFUNDED },
  rto: { $sum: RTO },
  refundValue: { $sum: { $ifNull: ['$refundedTotal', 0] } },
  rtoValue: { $sum: { $cond: [{ $eq: ['$rto', true] }, '$total', 0] } },
};

async function slices(workspaceId: string, start: Date, end: Date, key: unknown, opts: { minOrders?: number; limit?: number; sortBy?: 'rto' | 'refunded' | 'orders'; match?: Record<string, unknown> } = {}): Promise<ReturnSlice[]> {
  await dbConnect();
  return Order.aggregate<ReturnSlice>([
    { $match: { workspaceId: oid(workspaceId), placedAt: { $gte: start, $lt: end }, cancelledAt: null, ...opts.match } },
    { $group: { _id: key, ...SLICE } },
    { $match: { orders: { $gte: opts.minOrders ?? 1 } } },
    { $sort: { [opts.sortBy ?? 'rto']: -1, orders: -1 } },
    { $limit: opts.limit ?? 10 },
    { $project: { _id: 0, key: { $ifNull: ['$_id', ''] }, orders: 1, refunded: 1, rto: 1, refundValue: 1, rtoValue: 1 } },
  ]);
}

export async function returnTotals(workspaceId: string, start: Date, end: Date) {
  await dbConnect();
  const [r] = await Order.aggregate<ReturnSlice & { cod: number; codRto: number }>([
    { $match: { workspaceId: oid(workspaceId), placedAt: { $gte: start, $lt: end }, cancelledAt: null } },
    { $group: { _id: null, ...SLICE, cod: { $sum: COD }, codRto: { $sum: { $cond: [{ $and: [{ $eq: ['$paymentMethod', 'cod'] }, { $eq: ['$rto', true] }] }, 1, 0] } } } },
  ]);
  return r ?? { key: '', orders: 0, refunded: 0, rto: 0, refundValue: 0, rtoValue: 0, cod: 0, codRto: 0 };
}

export interface ReturnDay { day: string; orders: number; refunded: number; rto: number }

export async function returnSeries(workspaceId: string, start: Date, end: Date, tz: string): Promise<ReturnDay[]> {
  await dbConnect();
  const rows = await Order.aggregate<ReturnDay>([
    { $match: { workspaceId: oid(workspaceId), placedAt: { $gte: start, $lt: end }, cancelledAt: null } },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$placedAt', timezone: tz } }, orders: { $sum: 1 }, refunded: { $sum: REFUNDED }, rto: { $sum: RTO } } },
    { $project: { _id: 0, day: '$_id', orders: 1, refunded: 1, rto: 1 } },
  ]);
  return fillSeries(dayKeys(start, end, tz), rows, (day) => ({ day, orders: 0, refunded: 0, rto: 0 }));
}

export const returnsByPayment = (ws: string, s: Date, e: Date) => slices(ws, s, e, '$paymentMethod', { limit: 5, sortBy: 'orders' });
export const returnsByProvider = (ws: string, s: Date, e: Date) => slices(ws, s, e, { $toLower: { $ifNull: ['$checkoutProvider', 'shopify'] } }, { limit: 8, sortBy: 'orders' });
export const returnsByPincode = (ws: string, s: Date, e: Date) => slices(ws, s, e, '$shipping.pincode', { minOrders: 3, limit: 15, match: { 'shipping.pincode': { $nin: [null, ''] } } });
export const returnsByCity = (ws: string, s: Date, e: Date) => slices(ws, s, e, '$shipping.city', { minOrders: 3, limit: 10, match: { 'shipping.city': { $nin: [null, ''] } } });

/** Per product: orders containing it, and how many of those were refunded or RTO. */
export async function returnsByProduct(workspaceId: string, start: Date, end: Date, limit = 12) {
  await dbConnect();
  return Order.aggregate<ReturnSlice & { title: string }>([
    { $match: { workspaceId: oid(workspaceId), placedAt: { $gte: start, $lt: end }, cancelledAt: null, 'lineItems.0': { $exists: true } } },
    { $unwind: '$lineItems' },
    { $group: { _id: { $ifNull: ['$lineItems.productId', '$lineItems.title'] }, title: { $last: '$lineItems.title' }, ...SLICE } },
    { $match: { orders: { $gte: 3 } } },
    { $set: { bad: { $add: ['$rto', '$refunded'] } } },
    { $sort: { bad: -1, orders: -1 } },
    { $limit: limit },
    { $project: { _id: 0, key: { $toString: '$_id' }, title: 1, orders: 1, refunded: 1, rto: 1, refundValue: 1, rtoValue: 1 } },
  ]);
}

/** Customers with two or more RTOs (lifetime). */
export async function repeatRtoCustomers(workspaceId: string, limit = 20) {
  await dbConnect();
  const filter = { workspaceId: oid(workspaceId), 'stats.rtoOrders': { $gte: 2 } };
  const [rows, count] = await Promise.all([
    Customer.find(filter).sort({ 'stats.rtoOrders': -1, 'stats.lastOrderAt': -1 }).limit(limit).select('name phone stats').lean(),
    Customer.countDocuments(filter),
  ]);
  return { rows, count };
}
