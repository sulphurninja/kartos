import 'server-only';
import { randomUUID } from 'crypto';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Checkout from '@/models/Checkout';
import Store from '@/models/Store';
import Integration from '@/models/Integration';
import type { IIntegration } from '@/models/Integration';
import { emit } from '@/lib/events';
import { capRaw, parseGokwikBody, type ParsedCheckout } from './parse';

export { parseGokwikCart, parseGokwikCarts } from './parse';

const HOUR = 3_600_000;
/** Without a request_id, the same phone + cart value within this window is the same cart. */
const DEDUPE_WINDOW_MS = 6 * HOUR;
/** Guard against a runaway sender: carts accepted per webhook call. */
const MAX_PER_CALL = 200;

/**
 * GoKwik abandoned-cart webhook. GoKwik only calls it once a shopper has
 * dropped out of Kwik Checkout, so every cart is 'abandoned' on arrival and
 * checkout_abandoned is emitted straight away (once per cart). Field names
 * follow live GoKwik traffic (see parseGokwikBody). Every delivery, read or
 * not, is kept on the integration as `lastDelivery` and shown in the GoKwik
 * dialog, and each cart keeps its own raw payload.
 */
export async function handleGokwikWebhook(integration: Pick<IIntegration, 'workspaceId' | 'config'> & { _id?: unknown }, body: unknown): Promise<void> {
  const parsed = parseGokwikBody(body);
  const carts = parsed.carts.slice(0, MAX_PER_CALL);
  await dbConnect();
  // Keep the last payload and its outcome, whatever happened, so a shape we do not read yet is visible, not silently dropped.
  if (integration._id) {
    await Integration.updateOne(
      { _id: integration._id },
      { $set: { lastDelivery: { at: new Date(), saved: carts.length, skipped: [...new Set(parsed.skipped)].slice(0, 5), payload: capRaw(body, 12_000) } } },
    );
  }
  if (!carts.length) return;
  const workspaceId = String(integration.workspaceId);
  const ws = new mongoose.Types.ObjectId(workspaceId);

  const store = await Store.findOne({ workspaceId: ws, uninstalledAt: { $exists: false } }).select('shop').lean();
  const shop = store?.shop ?? (typeof integration.config?.shop === 'string' && integration.config.shop ? integration.config.shop : 'gokwik');

  // Raw payloads are stored per cart when the call carried one cart, else the whole body once (capped).
  const raw = capRaw(body);
  for (const cart of carts) {
    await upsertGokwikCart(workspaceId, ws, shop, cart, carts.length === 1 ? raw : undefined);
  }
}

async function upsertGokwikCart(workspaceId: string, ws: mongoose.Types.ObjectId, shop: string, cart: ParsedCheckout, raw: unknown) {
  const now = new Date();
  const droppedAt = cart.createdAt && cart.createdAt.getTime() <= now.getTime() ? cart.createdAt : now;

  // Dedupe: request_id, else phone + cart value within 6 hours.
  let token = cart.externalId ? `gk:${workspaceId}:${cart.externalId}` : undefined;
  if (!token && cart.phone) {
    const dup = await Checkout.findOne({
      workspaceId: ws, source: 'gokwik', phone: cart.phone,
      total: { $gte: cart.total - 1, $lte: cart.total + 1 },
      createdAt: { $gte: new Date(now.getTime() - DEDUPE_WINDOW_MS) },
    }).sort({ createdAt: -1 }).select('token').lean();
    token = dup?.token;
  }
  token ??= `gk:${workspaceId}:${randomUUID()}`;

  const existing = await Checkout.findOne({ token }).select('workspaceId status').lean();
  if (existing && String(existing.workspaceId) !== workspaceId) return;
  if (existing && ['completed', 'recovered'].includes(existing.status)) return;

  await Checkout.updateOne(
    { token, workspaceId: ws },
    {
      $set: {
        shop,
        step: cart.step,
        items: cart.items,
        currency: cart.currency,
        subtotal: cart.subtotal,
        discountTotal: cart.discountTotal,
        total: cart.total,
        ...(cart.externalId ? { externalId: cart.externalId } : {}),
        ...(cart.dropStage ? { dropStage: cart.dropStage } : {}),
        ...(cart.recoveryUrl ? { recoveryUrl: cart.recoveryUrl } : {}),
        ...(cart.customerKey ? { customerKey: cart.customerKey } : {}),
        ...(cart.name ? { name: cart.name } : {}),
        ...(cart.phone ? { phone: cart.phone } : {}),
        ...(cart.email ? { email: cart.email } : {}),
        ...(cart.address ? { address: cart.address } : {}),
        ...(cart.utm ? { utm: cart.utm } : {}),
        ...(cart.discountCode ? { discountCode: cart.discountCode } : {}),
        ...(cart.providerRisk ? { providerRisk: cart.providerRisk } : {}),
        ...(raw !== undefined ? { raw } : {}),
        // Expired GoKwik carts that come back are live again.
        ...(existing?.status === 'expired' ? { status: 'abandoned', abandonedAt: droppedAt, expiredAt: null, abandonEventAt: null } : {}),
      },
      $max: { lastActivityAt: droppedAt },
      $setOnInsert: { workspaceId: ws, token, source: 'gokwik', ...(existing ? {} : { status: 'abandoned', abandonedAt: droppedAt }), recovery: [] },
    },
    { upsert: true },
  );

  // Emit once per cart: claim the event slot atomically.
  const claimed = await Checkout.findOneAndUpdate(
    { token, workspaceId: ws, status: 'abandoned', abandonEventAt: null },
    { $set: { abandonEventAt: now } },
    { new: true },
  ).lean();
  if (!claimed || !(claimed.phone || claimed.email)) return;
  await emit({
    type: 'checkout_abandoned',
    workspaceId,
    checkoutId: String(claimed._id),
    customerKey: claimed.customerKey,
    phone: claimed.phone,
    email: claimed.email,
    name: claimed.name,
    value: claimed.total,
    recoveryUrl: claimed.recoveryUrl,
    source: 'gokwik',
    risk: claimed.providerRisk,
  });
}
