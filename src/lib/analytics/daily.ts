import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Order from '@/models/Order';
import { dayKeys, fillSeries } from './range';

export interface DayRow {
  day: string;
  revenue: number;
  orders: number;
  codOrders: number;
  prepaidOrders: number;
  codRevenue: number;
  prepaidRevenue: number;
}

const emptyDay = (day: string): DayRow => ({ day, revenue: 0, orders: 0, codOrders: 0, prepaidOrders: 0, codRevenue: 0, prepaidRevenue: 0 });

/**
 * Net revenue and orders per local day in [start, end), with the COD and
 * prepaid split. Gaps are filled with zeros so charts have every day.
 */
export async function dailySeries(workspaceId: string, start: Date, end: Date, tz: string): Promise<DayRow[]> {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const net = { $subtract: [{ $ifNull: ['$total', 0] }, { $ifNull: ['$refundedTotal', 0] }] };
  const rows = await Order.aggregate<DayRow>([
    { $match: { workspaceId: ws, placedAt: { $gte: start, $lt: end }, cancelledAt: null } },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$placedAt', timezone: tz } },
        revenue: { $sum: net },
        orders: { $sum: 1 },
        codOrders: { $sum: { $cond: [{ $eq: ['$paymentMethod', 'cod'] }, 1, 0] } },
        prepaidOrders: { $sum: { $cond: [{ $eq: ['$paymentMethod', 'prepaid'] }, 1, 0] } },
        codRevenue: { $sum: { $cond: [{ $eq: ['$paymentMethod', 'cod'] }, net, 0] } },
        prepaidRevenue: { $sum: { $cond: [{ $eq: ['$paymentMethod', 'prepaid'] }, net, 0] } },
      },
    },
    { $project: { _id: 0, day: '$_id', revenue: 1, orders: 1, codOrders: 1, prepaidOrders: 1, codRevenue: 1, prepaidRevenue: 1 } },
  ]);
  return fillSeries(dayKeys(start, end, tz), rows, emptyDay);
}
