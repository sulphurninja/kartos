import { after, NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db';
import Store from '@/models/Store';
import Customer from '@/models/Customer';
import Order from '@/models/Order';
import Checkout from '@/models/Checkout';
import TrackedEvent from '@/models/TrackedEvent';
import Product from '@/models/Product';
import { shopifyConfig } from '@/lib/shopify/config';
import { verifyWebhookHmac } from '@/lib/shopify/hmac';
import { importBackfillIfReady } from '@/lib/shopify/backfill';
import { customerKeyFor, fromWebhookOrder, normaliseEmail, normalisePhone, numericId } from '@/lib/commerce/normalize';
import { ingestOrders, rebuildCustomerStats } from '@/lib/commerce/ingest';
import { refreshRfm } from '@/lib/commerce/refresh';
import { reconcileOrderPoints } from '@/lib/loyalty/ledger';
import { emit } from '@/lib/events';
import { closeCheckoutForOrder, upsertShopifyCheckout } from '@/lib/checkout/ingest';
import { deleteProduct, upsertProductFromWebhook } from '@/lib/catalog/products';

export const dynamic = 'force-dynamic';

/**
 * Every Shopify webhook lands here. We verify the HMAC over the raw body,
 * answer 200 immediately (Shopify retries anything slower than 5s), then do
 * the work after the response. All handlers are idempotent upserts, so
 * Shopify's at-least-once delivery can't double-count.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const raw = await req.text();
  if (!verifyWebhookHmac(raw, req.headers.get('x-shopify-hmac-sha256'), shopifyConfig().apiSecret)) {
    return new NextResponse('invalid hmac', { status: 401 });
  }
  const topic = req.headers.get('x-shopify-topic') ?? '';
  const shop = (req.headers.get('x-shopify-shop-domain') ?? '').toLowerCase();
  const payload = JSON.parse(raw) as Record<string, any>;

  after(async () => {
    try {
      await handle(topic, shop, payload);
    } catch (err) {
      console.error(`[webhook] ${topic} for ${shop} failed`, err);
    }
  });
  return NextResponse.json({ ok: true });
}

async function handle(topic: string, shop: string, payload: Record<string, any>) {
  await dbConnect();
  const store = await Store.findOne({ shop }).select('workspaceId shop sync uninstalledAt').lean();
  if (!store) return;
  const workspaceId = String(store.workspaceId);
  await Store.updateOne({ shop }, { $set: { lastWebhookAt: new Date() } });

  switch (topic) {
    case 'orders/create':
    case 'orders/updated':
    case 'orders/fulfilled':
    case 'orders/cancelled': {
      if (store.uninstalledAt) return;
      const order = fromWebhookOrder(payload);
      const before = await Order.findOne({ workspaceId: store.workspaceId, shop, orderId: order.orderId }).select('fulfillmentStatus').lean();
      const keys = await ingestOrders(workspaceId, shop, [order]);
      if (keys.length) await rebuildCustomerStats(workspaceId, shop, keys);
      await refreshRfm(workspaceId, shop);

      const key = keys[0];
      const base = { workspaceId, orderId: order.orderId, customerKey: key, phone: order.customer?.phone, email: order.customer?.email, name: order.customer?.name, value: order.total };
      if (!before && !order.cancelledAt) {
        const prior = key ? await Order.countDocuments({ workspaceId: store.workspaceId, shop, customerKey: key, orderId: { $ne: order.orderId }, cancelledAt: null }) : 0;
        await closeCheckoutForOrder(workspaceId, shop, { orderId: order.orderId, checkoutToken: order.checkoutToken, phone: order.customer?.phone, email: order.customer?.email, total: order.total, placedAt: order.placedAt });
        await emit({ type: 'order_placed', ...base, isCod: order.paymentMethod === 'cod', isFirst: prior === 0, checkoutToken: order.checkoutToken, orderName: typeof payload.name === 'string' ? payload.name : undefined });
      }
      // Cancelled or refunded: take back loyalty points (idempotent, no-op otherwise).
      if (before && (order.cancelledAt || order.refundedTotal)) {
        await reconcileOrderPoints(workspaceId, order.orderId).catch((err) => console.error('[webhooks] loyalty reconcile failed', err));
      }
      if (order.fulfillmentStatus === 'fulfilled' && before && before.fulfillmentStatus !== 'fulfilled') {
        await emit({ type: 'order_fulfilled', ...base });
      }
      return;
    }

    case 'checkouts/create':
    case 'checkouts/update':
      if (store.uninstalledAt) return;
      await upsertShopifyCheckout(workspaceId, shop, payload);
      return;

    case 'products/create':
    case 'products/update':
      await upsertProductFromWebhook(workspaceId, shop, payload);
      return;

    case 'products/delete':
      await deleteProduct(workspaceId, shop, payload.id);
      return;

    case 'bulk_operations/finish':
      await importBackfillIfReady(store);
      return;

    case 'app/uninstalled':
      // Keep the data (the merchant may reinstall); tokens are dead anyway.
      await Store.updateOne({ shop }, { $set: { uninstalledAt: new Date() } });
      return;

    /* ── GDPR (mandatory for App Store apps) ─────────────────── */
    case 'customers/data_request':
      // We must hand the merchant this customer's data within 30 days. Logged for the support queue.
      console.warn(`[gdpr] data request for ${shop}, customer ${numericId(payload.customer?.id)}`);
      return;

    case 'customers/redact': {
      const keys = [
        customerKeyFor({ shopifyId: payload.customer?.id ? numericId(payload.customer.id) : undefined }),
        customerKeyFor({ phone: normalisePhone(payload.customer?.phone) }),
        customerKeyFor({ email: normaliseEmail(payload.customer?.email) }),
      ].filter(Boolean) as string[];
      await Customer.deleteMany({ workspaceId: store.workspaceId, shop, customerKey: { $in: keys } });
      // Keep order totals for the merchant's revenue history, drop the link to the person.
      await Order.updateMany({ workspaceId: store.workspaceId, shop, customerKey: { $in: keys } }, { $unset: { customerKey: 1 } });
      return;
    }

    case 'shop/redact':
      // 48h after uninstall: erase everything we hold for this shop.
      await Promise.all([
        Customer.deleteMany({ shop }),
        Order.deleteMany({ shop }),
        Checkout.deleteMany({ shop }),
        TrackedEvent.deleteMany({ shop }),
        Product.deleteMany({ shop }),
      ]);
      await Store.deleteOne({ shop });
      return;
  }
}
