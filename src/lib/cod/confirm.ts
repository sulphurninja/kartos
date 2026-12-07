import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Order, { type IOrder } from '@/models/Order';
import Customer from '@/models/Customer';
import { audit } from '@/lib/audit';
import { normalisePhone } from '@/lib/commerce/normalize';
import { TAG_CANCELLED, TAG_CONFIRMED, TAG_NO_RESPONSE, cancelShopifyOrder, shopifyErrorText, tagOrder, untagOrder } from './shopify';

const DAY = 86_400_000;
const oid = (id: string) => new mongoose.Types.ObjectId(id);
/** A reply by phone only matches COD orders placed this recently. */
const REPLY_WINDOW_DAYS = 7;

type OrderRow = Pick<IOrder, 'orderId' | 'shop' | 'orderName' | 'paymentMethod' | 'cancelledAt' | 'fulfillmentStatus' | 'codConfirmation' | 'total'> & { _id: mongoose.Types.ObjectId };

async function findOrderForReply(workspaceId: string, input: { orderId?: string; phone?: string }): Promise<OrderRow | null> {
  const ws = oid(workspaceId);
  const fields = 'orderId shop orderName paymentMethod cancelledAt fulfillmentStatus codConfirmation total';
  if (input.orderId) {
    const id = input.orderId.replace(/^gid:\/\/shopify\/Order\//, '');
    const or: Record<string, unknown>[] = [{ orderId: id }];
    if (/^[a-f0-9]{24}$/i.test(id)) or.push({ _id: oid(id) });
    return Order.findOne({ workspaceId: ws, $or: or }).select(fields).lean<OrderRow>();
  }
  const phone = normalisePhone(input.phone);
  if (!phone) return null;
  const keys = new Set<string>([`ph:${phone}`]);
  const customers = await Customer.find({ workspaceId: ws, phone }).select('customerKey').limit(20).lean();
  for (const c of customers) keys.add(c.customerKey);
  const base = {
    workspaceId: ws,
    paymentMethod: 'cod',
    cancelledAt: null,
    customerKey: { $in: [...keys] },
    placedAt: { $gte: new Date(Date.now() - REPLY_WINDOW_DAYS * DAY) },
  };
  // Prefer the order we asked about; fall back to one that timed out or was never asked.
  return (await Order.findOne({ ...base, 'codConfirmation.status': 'pending' }).sort({ placedAt: -1 }).select(fields).lean<OrderRow>())
    ?? Order.findOne({ ...base, $or: [{ 'codConfirmation.status': 'no_response' }, { 'codConfirmation.status': { $exists: false } }] }).sort({ placedAt: -1 }).select(fields).lean<OrderRow>();
}

/**
 * A shopper answered the COD confirmation (button reply via Zaptick, or a
 * manual action). Find the order (by id, else the latest pending COD order
 * for the phone), record the answer, tag it in Shopify and, on cancel,
 * cancel it in Shopify. Shopify failures never lose the answer: it is
 * saved first and the failure is kept on the order and in `error`.
 */
export async function applyCodReply(
  workspaceId: string,
  input: { orderId?: string; phone?: string; answer: 'confirm' | 'cancel'; channel?: string; actorUserId?: string },
): Promise<{ orderId?: string; applied: boolean; error?: string }> {
  await dbConnect();
  const order = await findOrderForReply(workspaceId, input);
  if (!order) return { applied: false, error: 'No matching COD order found.' };
  const label = order.orderName ?? `#${order.orderId}`;
  const status = input.answer === 'confirm' ? 'confirmed' : 'cancelled';

  if (order.cancelledAt) return { orderId: order.orderId, applied: false, error: `Order ${label} is already cancelled.` };
  if (order.codConfirmation?.status === status) return { orderId: order.orderId, applied: false };
  const shipped = order.fulfillmentStatus === 'fulfilled' || order.fulfillmentStatus === 'partial';

  const channel = input.channel ?? (input.actorUserId ? 'manual' : 'whatsapp');
  const now = new Date();
  // Conditional write so two replies racing each other apply once.
  const res = await Order.updateOne(
    { _id: order._id, 'codConfirmation.status': { $ne: status } },
    { $set: { codConfirmation: { status, at: now, channel } } },
  );
  if (!res.modifiedCount) return { orderId: order.orderId, applied: false };

  let error: string | undefined;
  try {
    if (status === 'confirmed') {
      await tagOrder(order.shop, order.orderId, [TAG_CONFIRMED]);
      await untagOrder(order.shop, order.orderId, [TAG_CANCELLED, TAG_NO_RESPONSE]).catch(() => undefined);
    } else {
      await tagOrder(order.shop, order.orderId, [TAG_CANCELLED]);
      await untagOrder(order.shop, order.orderId, [TAG_CONFIRMED]).catch(() => undefined);
      if (shipped) error = `Order ${label} has already shipped, so it was not cancelled in Shopify. Stop the shipment with your courier.`;
      else await cancelShopifyOrder(order.shop, order.orderId, `Cancelled by the shopper in COD confirmation (${channel}) via Kartos.`);
    }
  } catch (err) {
    error = shopifyErrorText(err);
  }
  if (error) await Order.updateOne({ _id: order._id }, { $set: { 'codConfirmation.error': error } });

  const actor = input.actorUserId
    ? { kind: 'user' as const, userId: input.actorUserId }
    : { kind: 'system' as const, label: channel === 'whatsapp' ? 'Shopper on WhatsApp' : `Shopper (${channel})` };
  await audit(workspaceId, actor, status === 'confirmed' ? 'cod.confirmed' : 'cod.cancelled', `Order ${label}`, error ? `Saved, but Shopify: ${error}` : undefined);

  return { orderId: order.orderId, applied: true, error };
}

/** Mark a COD order as awaiting confirmation (called when the confirmation message is sent). */
export async function markCodPending(workspaceId: string, orderId: string): Promise<void> {
  await dbConnect();
  await Order.updateOne(
    {
      workspaceId: oid(workspaceId),
      orderId: orderId.replace(/^gid:\/\/shopify\/Order\//, ''),
      paymentMethod: 'cod',
      cancelledAt: null,
      // Never downgrade an answer the shopper already gave.
      'codConfirmation.status': { $nin: ['confirmed', 'cancelled', 'pending'] },
    },
    { $set: { codConfirmation: { status: 'pending', at: new Date(), channel: 'whatsapp' } } },
  );
}

/** Used by the expiry job: mark one pending order no_response, tag it, and optionally cancel it. */
export async function expireOne(workspaceId: string, order: OrderRow, autoCancel: boolean): Promise<'expired' | 'cancelled' | 'skipped'> {
  const res = await Order.updateOne(
    { _id: order._id, 'codConfirmation.status': 'pending' },
    { $set: { 'codConfirmation.status': 'no_response', 'codConfirmation.at': new Date() } },
  );
  if (!res.modifiedCount) return 'skipped';
  const label = order.orderName ?? `#${order.orderId}`;
  const shipped = order.fulfillmentStatus === 'fulfilled' || order.fulfillmentStatus === 'partial';
  let error: string | undefined;
  let cancelled = false;
  try {
    await tagOrder(order.shop, order.orderId, [TAG_NO_RESPONSE]);
    if (autoCancel && !shipped && !order.cancelledAt) {
      await cancelShopifyOrder(order.shop, order.orderId, 'No reply to the COD confirmation; auto-cancelled by Kartos.');
      await tagOrder(order.shop, order.orderId, [TAG_CANCELLED]).catch(() => undefined);
      cancelled = true;
    }
  } catch (err) {
    error = shopifyErrorText(err);
    await Order.updateOne({ _id: order._id }, { $set: { 'codConfirmation.error': error } });
  }
  await audit(workspaceId, { kind: 'system', label: 'COD confirmation' }, cancelled ? 'cod.auto_cancelled' : 'cod.no_response', `Order ${label}`, error);
  return cancelled ? 'cancelled' : 'expired';
}

export type { OrderRow as CodOrderRow };
