import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Order from '@/models/Order';
import type { IIntegration } from '@/models/Integration';
import { rebuildCustomerStats } from '@/lib/commerce/ingest';
import { parseShiprocketEvent } from './shiprocket-parse';

export { parseShiprocketEvent } from './shiprocket-parse';

/**
 * Shiprocket tracking webhook: keep the order's courier status, mark it
 * delivered or RTO. Orders are matched by AWB (once known), else by the
 * Shopify order number/name or id Shiprocket echoes back. RTO feeds the
 * customer's history and pincode stats that the COD risk score reads.
 */
export async function handleShiprocketWebhook(integration: Pick<IIntegration, 'workspaceId' | 'config'>, body: unknown): Promise<void> {
  const ev = parseShiprocketEvent(body);
  if (!ev || (!ev.awb && !ev.orderRefs.length)) return;
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(String(integration.workspaceId));

  const or: Record<string, unknown>[] = [];
  if (ev.awb) or.push({ awb: ev.awb });
  if (ev.orderRefs.length) {
    or.push({ orderId: { $in: ev.orderRefs } });
    or.push({ orderName: { $in: ev.orderRefs.flatMap((r) => [`#${r}`, r]) } });
  }
  const order = await Order.findOne({ workspaceId: ws, $or: or }).sort({ placedAt: -1 }).select('_id shop customerKey rto courierStatusAt').lean();
  if (!order) return;
  // Webhooks can arrive out of order: never let an older scan overwrite a newer one.
  if (ev.at && order.courierStatusAt && ev.at < order.courierStatusAt) return;

  const at = ev.at ?? new Date();
  const set: Record<string, unknown> = { courierStatus: ev.status, courierStatusAt: at };
  if (ev.awb && !ev.isReturn) set.awb = ev.awb;
  if (ev.kind === 'rto') Object.assign(set, { rto: true, rtoSource: 'shiprocket' });
  if (ev.kind === 'delivered') set.deliveredAt = at;
  await Order.updateOne({ _id: order._id }, { $set: set });

  if (ev.kind === 'rto' && !order.rto && order.customerKey) {
    await rebuildCustomerStats(String(integration.workspaceId), order.shop, [order.customerKey]);
  }
}
