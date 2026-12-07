import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Checkout, { type ICheckout, type Channel } from '@/models/Checkout';
import { normaliseEmail, normalisePhone } from '@/lib/commerce/normalize';
import { parseShopifyCheckout } from './parse';
import { messagedCheckouts } from './messages';

export { recordRecoveryAttempt } from './messages';

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const DAY = 86_400_000;
/** How far back an order may close a checkout it can only match by phone or email. */
export const MATCH_WINDOW_DAYS = 7;

/**
 * checkouts/create + checkouts/update webhook (REST JSON) -> Checkout row.
 * Idempotent: keyed on the checkout token, lastActivityAt only moves
 * forward, and closed sessions are never reopened by a late update.
 */
export async function upsertShopifyCheckout(workspaceId: string, shop: string, payload: Record<string, any>): Promise<void> {
  const p = parseShopifyCheckout(payload);
  if (!p.token) return;
  await dbConnect();
  const ws = oid(workspaceId);

  const existing = await Checkout.findOne({ token: p.token }).select('workspaceId status').lean();
  if (existing && String(existing.workspaceId) !== workspaceId) return; // never cross tenants
  if (existing && (existing.status === 'completed' || existing.status === 'recovered')) return;

  const activity = p.updatedAt ?? new Date();
  const set: Record<string, unknown> = {
    shop,
    externalId: p.externalId,
    step: p.step,
    items: p.items,
    currency: p.currency,
    subtotal: p.subtotal,
    discountTotal: p.discountTotal,
    total: p.total,
    ...(p.recoveryUrl ? { recoveryUrl: p.recoveryUrl } : {}),
    ...(p.discountCode ? { discountCode: p.discountCode } : {}),
    ...(p.customerKey ? { customerKey: p.customerKey } : {}),
    ...(p.name ? { name: p.name } : {}),
    ...(p.phone ? { phone: p.phone } : {}),
    ...(p.email ? { email: p.email } : {}),
    ...(p.address ? { address: p.address } : {}),
    ...(p.utm ? { utm: p.utm } : {}),
  };
  if (p.completedAt) set.completedAt = p.completedAt;
  // A paid checkout that never went quiet is simply complete; an abandoned
  // one waits for its order so recovery can be credited (closeCheckoutForOrder).
  if (p.completedAt && (!existing || existing.status === 'open')) set.status = 'completed';
  // Activity after expiry is a new attempt: back into the funnel.
  if (!p.completedAt && existing?.status === 'expired') Object.assign(set, { status: 'open', expiredAt: null, abandonedAt: null, abandonEventAt: null });

  await Checkout.updateOne(
    { token: p.token, workspaceId: ws },
    {
      $set: set,
      $max: { lastActivityAt: activity },
      $setOnInsert: { workspaceId: ws, token: p.token, source: 'shopify', ...(set.status ? {} : { status: 'open' }), recovery: [] },
    },
    { upsert: true },
  );
}

/**
 * An order arrived: close the checkout it came from. Matched by checkout
 * token, else by phone or email within 7 days. An abandoned checkout we
 * messaged becomes 'recovered' (revenue credited); anything else
 * 'completed'. Other open carts from the same shopper close too, so the
 * recovery journey stops chasing someone who already bought.
 */
export async function closeCheckoutForOrder(
  workspaceId: string,
  shop: string,
  order: { orderId: string; checkoutToken?: string; phone?: string; email?: string; total: number; placedAt: Date },
): Promise<void> {
  void shop; // GoKwik carts may carry a different shop label; tenancy is by workspace.
  await dbConnect();
  const ws = oid(workspaceId);
  const placedAt = order.placedAt ?? new Date();
  const phone = normalisePhone(order.phone);
  const email = normaliseEmail(order.email);

  // Idempotency: this order already closed a checkout.
  if (await Checkout.exists({ workspaceId: ws, orderId: order.orderId })) return;

  const since = new Date(placedAt.getTime() - MATCH_WINDOW_DAYS * DAY);
  const until = new Date(placedAt.getTime() + 60 * 60_000);
  const who = [...(phone ? [{ phone }] : []), ...(email ? [{ email }] : [])];

  let match: ICheckout | null = null;
  if (order.checkoutToken) match = await Checkout.findOne({ workspaceId: ws, token: order.checkoutToken, orderId: { $exists: false } });
  if (!match && who.length) {
    match = await Checkout.findOne({
      workspaceId: ws,
      status: { $in: ['abandoned', 'open'] },
      $or: who,
      lastActivityAt: { $gte: since, $lte: until },
    }).sort({ status: 1, lastActivityAt: -1 }); // 'abandoned' sorts before 'open'
  }

  if (match) {
    const wasAbandoned = match.status === 'abandoned' || (match.status === 'expired' && !!match.abandonedAt);
    let messaged = match.recovery.some((r) => r.status !== 'failed');
    if (wasAbandoned && !messaged) messaged = (await messagedCheckouts(workspaceId, [String(match._id)])).messaged.has(String(match._id));
    const recovered = wasAbandoned && messaged;
    const lastChannel: Channel = [...match.recovery].reverse().find((r) => r.status !== 'failed')?.channel ?? 'whatsapp';

    await Checkout.updateOne(
      { _id: match._id, orderId: { $exists: false } },
      {
        $set: {
          status: recovered ? 'recovered' : 'completed',
          orderId: order.orderId,
          completedAt: placedAt,
          ...(recovered ? { recoveredValue: order.total, recoveredAt: placedAt, recoveredBy: lastChannel } : {}),
          ...(recovered && match.recovery.length ? { [`recovery.${match.recovery.length - 1}.status`]: 'converted' } : {}),
        },
      },
    );
  }

  // Sibling carts from the same shopper: stop chasing them, no credit.
  if (who.length) {
    await Checkout.updateMany(
      { workspaceId: ws, status: { $in: ['open', 'abandoned'] }, $or: who, lastActivityAt: { $gte: since, $lte: until }, ...(match ? { _id: { $ne: match._id } } : {}) },
      { $set: { status: 'completed', completedAt: placedAt } },
    );
  }
}
