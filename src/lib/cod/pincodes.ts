import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Order from '@/models/Order';

export interface PincodeRow {
  pincode: string;
  city?: string;
  state?: string;
  /** Non-cancelled orders. */
  orders: number;
  codOrders: number;
  /** Orders that left the warehouse (fulfilled, delivered or RTO): the RTO base. */
  shipped: number;
  rto: number;
  /** rto / shipped, 0-1. */
  rate: number;
}

/** A pincode needs this many shipped orders before its RTO rate is shown as meaningful. */
export const MIN_SHIPPED = 5;
export const DEFAULT_EXPORT_RATE = 0.25;

/** Per-pincode order and RTO counts over the last `days`, worst first. */
export async function pincodeTable(workspaceId: string, opts: { days?: number; limit?: number; minShipped?: number } = {}): Promise<PincodeRow[]> {
  await dbConnect();
  const days = opts.days ?? 180;
  const rows = await Order.aggregate<PincodeRow & { _id: string }>([
    { $match: {
      workspaceId: new mongoose.Types.ObjectId(workspaceId),
      cancelledAt: null,
      'shipping.pincode': { $exists: true, $nin: [null, ''] },
      placedAt: { $gte: new Date(Date.now() - days * 86_400_000) },
    } },
    { $group: {
      _id: '$shipping.pincode',
      city: { $last: '$shipping.city' },
      state: { $last: '$shipping.state' },
      orders: { $sum: 1 },
      codOrders: { $sum: { $cond: [{ $eq: ['$paymentMethod', 'cod'] }, 1, 0] } },
      shipped: { $sum: { $cond: [{ $or: [{ $eq: ['$fulfillmentStatus', 'fulfilled'] }, { $eq: ['$rto', true] }, { $gt: ['$deliveredAt', null] }] }, 1, 0] } },
      rto: { $sum: { $cond: ['$rto', 1, 0] } },
    } },
    { $match: { shipped: { $gte: opts.minShipped ?? 1 } } },
    { $addFields: { rate: { $cond: [{ $gt: ['$shipped', 0] }, { $divide: ['$rto', '$shipped'] }, 0] } } },
    { $sort: { rate: -1, rto: -1, orders: -1 } },
    { $limit: opts.limit ?? 500 },
  ]).allowDiskUse(true);
  return rows.map(({ _id, ...r }) => ({ ...r, pincode: _id }));
}

/** CSV-safe cell. */
export function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s;
}
