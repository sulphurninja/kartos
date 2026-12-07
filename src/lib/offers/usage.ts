import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Order from '@/models/Order';

/**
 * Uses and revenue per code, read from orders (Order.discountCodes holds
 * uppercased codes). Cancelled orders don't count; revenue is net of refunds.
 */
export async function offerUsage(workspaceId: string, codes: string[]): Promise<Map<string, { uses: number; revenue: number }>> {
  const out = new Map<string, { uses: number; revenue: number }>();
  if (!codes.length) return out;
  await dbConnect();
  const upper = [...new Set(codes.map((c) => c.toUpperCase()))];
  const rows = await Order.aggregate<{ _id: string; uses: number; revenue: number }>([
    { $match: { workspaceId: new mongoose.Types.ObjectId(workspaceId), discountCodes: { $in: upper }, cancelledAt: null } },
    { $unwind: '$discountCodes' },
    { $match: { discountCodes: { $in: upper } } },
    { $group: { _id: '$discountCodes', uses: { $sum: 1 }, revenue: { $sum: { $max: [0, { $subtract: ['$total', { $ifNull: ['$refundedTotal', 0] }] }] } } } },
  ]);
  for (const r of rows) out.set(r._id, { uses: r.uses, revenue: r.revenue });
  return out;
}
