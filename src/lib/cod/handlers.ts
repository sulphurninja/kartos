import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import { onCommerceEvent, type CommerceEvent } from '@/lib/events';
import { getSettings } from '@/lib/settings';
import { audit } from '@/lib/audit';
import Order from '@/models/Order';
import { scoreCodRisk } from './risk';
import { TAG_HIGH_RISK, shopifyErrorText, tagOrder } from './shopify';

const DAY = 86_400_000;
/** Look-back for pincode RTO stats and store AOV. */
const PINCODE_LOOKBACK_DAYS = 365;
const AOV_LOOKBACK_DAYS = 90;
/** Fulfilled, no RTO and this old: treat as delivered when no courier data exists. */
const ASSUME_DELIVERED_AFTER_DAYS = 14;

/** Pincode RTO stats: shipped (fulfilled) non-cancelled orders, and how many came back. */
export async function pincodeStats(ws: mongoose.Types.ObjectId, pincode: string, excludeOrderId?: string) {
  const [row] = await Order.aggregate<{ orders: number; rto: number }>([
    { $match: {
      workspaceId: ws, 'shipping.pincode': pincode, cancelledAt: null,
      placedAt: { $gte: new Date(Date.now() - PINCODE_LOOKBACK_DAYS * DAY) },
      $or: [{ fulfillmentStatus: 'fulfilled' }, { rto: true }, { deliveredAt: { $exists: true } }],
      ...(excludeOrderId ? { orderId: { $ne: excludeOrderId } } : {}),
    } },
    { $group: { _id: null, orders: { $sum: 1 }, rto: { $sum: { $cond: ['$rto', 1, 0] } } } },
  ]);
  return row ?? { orders: 0, rto: 0 };
}

async function scoreOrder(e: Extract<CommerceEvent, { type: 'order_placed' }>) {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(e.workspaceId);
  const order = await Order.findOne({ workspaceId: ws, orderId: e.orderId })
    .select('shop orderId orderName customerKey placedAt total paymentMethod cancelledAt shipping lineItems risk providerRisk tags')
    .lean();
  if (!order) return;
  if (e.orderName && order.orderName !== e.orderName) await Order.updateOne({ _id: order._id }, { $set: { orderName: e.orderName } });
  if (!e.isCod || order.cancelledAt) return;
  if (order.risk?.source === 'model' && typeof order.risk.score === 'number') return; // already scored: events repeat

  const settings = await getSettings(e.workspaceId);
  const now = Date.now();
  const [history, pin, aov] = await Promise.all([
    order.customerKey
      ? Order.aggregate<{ orders: number; rto: number; delivered: number }>([
          { $match: { workspaceId: ws, customerKey: order.customerKey, orderId: { $ne: order.orderId }, cancelledAt: null, placedAt: { $lt: order.placedAt } } },
          { $group: {
            _id: null,
            orders: { $sum: 1 },
            rto: { $sum: { $cond: ['$rto', 1, 0] } },
            delivered: { $sum: { $cond: [{ $and: [{ $ne: ['$rto', true] }, { $or: [
              { $gt: ['$deliveredAt', null] },
              { $and: [{ $eq: ['$fulfillmentStatus', 'fulfilled'] }, { $lt: ['$placedAt', new Date(now - ASSUME_DELIVERED_AFTER_DAYS * DAY)] }] },
            ] }] }, 1, 0] } },
          } },
        ]).then((r) => r[0])
      : Promise.resolve(undefined),
    order.shipping?.pincode ? pincodeStats(ws, order.shipping.pincode, order.orderId) : Promise.resolve(undefined),
    Order.aggregate<{ aov: number }>([
      { $match: { workspaceId: ws, cancelledAt: null, placedAt: { $gte: new Date(now - AOV_LOOKBACK_DAYS * DAY) } } },
      { $group: { _id: null, aov: { $avg: '$total' } } },
    ]).then((r) => r[0]?.aov),
  ]);

  const providerRisk = order.providerRisk ?? (order.risk?.source === 'checkout' ? order.risk.band : undefined);
  const result = scoreCodRisk({
    orderValue: order.total,
    storeAov: aov,
    history: history ?? { orders: 0, delivered: 0, rto: 0 },
    isFirstOrder: e.isFirst,
    pincode: order.shipping?.pincode,
    pincodeStats: pin,
    blockedPincodes: settings.cod.blockedPincodes,
    providerRisk,
    address: order.shipping,
    placedAt: order.placedAt,
    timeZone: settings.timezone,
    lineItems: order.lineItems,
    phone: e.phone,
    highRiskScore: settings.cod.highRiskScore,
  });

  await Order.updateOne(
    { _id: order._id },
    { $set: {
      risk: { band: result.band, score: result.score, source: 'model', reasons: result.reasons.slice(0, 8) },
      ...(providerRisk ? { providerRisk } : {}),
    } },
  );

  if (result.score >= settings.cod.highRiskScore) {
    const label = e.orderName ?? `#${order.orderId}`;
    try {
      await tagOrder(order.shop, order.orderId, [TAG_HIGH_RISK]);
    } catch (err) {
      await audit(e.workspaceId, { kind: 'system', label: 'COD risk' }, 'cod.tag_failed', `Order ${label}`, shopifyErrorText(err));
    }
  }
}

onCommerceEvent(async (e) => {
  if (e.type === 'order_placed') await scoreOrder(e);
});
