import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Order from '@/models/Order';
import Customer from '@/models/Customer';
import { customerKeyFor, type OrderInput } from './normalize';

/**
 * The one ingestion path for orders, whatever their source (bulk backfill,
 * webhooks, hosted checkout, dev seed). Writes are idempotent upserts, so
 * replaying a webhook or re-running a backfill never double-counts.
 */

const oid = (id: string | mongoose.Types.ObjectId) => new mongoose.Types.ObjectId(String(id));
const CHUNK = 1000;

async function chunked<T>(items: T[], fn: (batch: T[]) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += CHUNK) await fn(items.slice(i, i + CHUNK));
}

/** Upsert orders and their customers' identity. Returns the touched customer keys. */
export async function ingestOrders(
  workspaceId: string,
  shop: string,
  orders: OrderInput[],
  source: 'shopify' | 'hosted' = 'shopify',
): Promise<string[]> {
  if (orders.length === 0) return [];
  await dbConnect();
  const ws = oid(workspaceId);

  await chunked(orders, (batch) =>
    Order.bulkWrite(
      batch.map((o) => ({
        updateOne: {
          filter: { workspaceId: ws, shop, orderId: o.orderId },
          update: {
            $set: {
              source,
              customerKey: customerKeyFor(o.customer),
              placedAt: o.placedAt,
              cancelledAt: o.cancelledAt ?? null,
              currency: o.currency,
              total: o.total,
              subtotal: o.subtotal,
              discountTotal: o.discountTotal,
              refundedTotal: o.refundedTotal,
              paymentMethod: o.paymentMethod,
              financialStatus: o.financialStatus,
              fulfillmentStatus: o.fulfillmentStatus,
              itemCount: o.itemCount,
              ...(o.utm ? { utm: o.utm } : {}),
              ...(o.shipping ? { shipping: o.shipping } : {}),
              ...(o.lineItems?.length ? { lineItems: o.lineItems } : {}),
              ...(o.discountCodes ? { discountCodes: o.discountCodes.map((c) => c.toUpperCase()) } : {}),
              ...(o.tags ? { tags: o.tags } : {}),
              ...(o.checkoutProvider ? { checkoutProvider: o.checkoutProvider } : {}),
              ...(o.checkoutToken ? { checkoutToken: o.checkoutToken } : {}),
              ...(o.providerRisk ? { providerRisk: o.providerRisk } : {}),
              ...(o.rto ? { rto: true, rtoSource: 'tag' } : {}),
            },
            // Seed risk from the checkout once; later updates must not clobber Kartos's COD score.
            ...(o.providerRisk ? { $setOnInsert: { risk: { band: o.providerRisk, source: 'checkout' } } } : {}),
          },
          upsert: true,
        },
      })),
      { ordered: false },
    ),
  );

  // Identity: newest known values win, unknown values never erase known ones.
  const identities = new Map<string, NonNullable<OrderInput['customer']>>();
  for (const o of [...orders].sort((a, b) => a.placedAt.getTime() - b.placedAt.getTime())) {
    const key = customerKeyFor(o.customer);
    if (!key || !o.customer) continue;
    identities.set(key, { ...identities.get(key), ...Object.fromEntries(Object.entries(o.customer).filter(([, v]) => v)) });
  }

  await chunked([...identities.entries()], (batch) =>
    Customer.bulkWrite(
      batch.map(([customerKey, c]) => ({
        updateOne: {
          filter: { workspaceId: ws, shop, customerKey },
          update: {
            $set: {
              ...(c.shopifyId ? { shopifyCustomerId: c.shopifyId } : {}),
              ...(c.email ? { email: c.email } : {}),
              ...(c.phone ? { phone: c.phone } : {}),
              ...(c.name ? { name: c.name } : {}),
            },
            $setOnInsert: { workspaceId: ws, shop, customerKey },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    ),
  );

  return [...identities.keys()];
}

interface StatsRow {
  _id: string;
  ordersCount: number;
  gross: number;
  refunded: number;
  first: Date;
  last: Date;
  cod: number;
  rto: number;
  returned: number;
  discounted: number;
}

/**
 * Recompute denormalised order stats for customers from the Order
 * collection. Pass `keys` for an incremental update (webhooks), or omit it
 * to rebuild a whole store (after a backfill). Cancelled orders don't count.
 */
export async function rebuildCustomerStats(workspaceId: string, shop: string, keys?: string[]): Promise<number> {
  await dbConnect();
  const ws = oid(workspaceId);
  const match: Record<string, unknown> = { workspaceId: ws, shop, cancelledAt: null, customerKey: { $ne: null } };
  if (keys) match.customerKey = { $in: keys };

  const cursor = Order.aggregate<StatsRow>([
    { $match: match },
    {
      $group: {
        _id: '$customerKey',
        ordersCount: { $sum: 1 },
        gross: { $sum: '$total' },
        refunded: { $sum: '$refundedTotal' },
        first: { $min: '$placedAt' },
        last: { $max: '$placedAt' },
        cod: { $sum: { $cond: [{ $eq: ['$paymentMethod', 'cod'] }, 1, 0] } },
        rto: { $sum: { $cond: ['$rto', 1, 0] } },
        returned: { $sum: { $cond: [{ $gt: ['$refundedTotal', 0] }, 1, 0] } },
        discounted: { $sum: { $cond: [{ $gt: ['$discountTotal', 0] }, 1, 0] } },
      },
    },
  ])
    .allowDiskUse(true)
    .cursor({ batchSize: CHUNK });

  const seen = new Set<string>();
  let batch: StatsRow[] = [];
  const flush = async () => {
    if (!batch.length) return;
    await Customer.bulkWrite(
      batch.map((r) => {
        const totalSpent = Math.max(0, r.gross - r.refunded);
        const spanDays = (r.last.getTime() - r.first.getTime()) / 86_400_000;
        return {
          updateOne: {
            filter: { workspaceId: ws, shop, customerKey: r._id },
            update: {
              $set: {
                stats: {
                  ordersCount: r.ordersCount,
                  totalSpent,
                  aov: r.ordersCount ? totalSpent / r.ordersCount : 0,
                  firstOrderAt: r.first,
                  lastOrderAt: r.last,
                  codOrders: r.cod,
                  rtoOrders: r.rto,
                  returnedOrders: r.returned,
                  discountedOrders: r.discounted,
                  avgGapDays: r.ordersCount > 1 ? spanDays / (r.ordersCount - 1) : undefined,
                },
              },
            },
          },
        };
      }),
      { ordered: false },
    );
    batch = [];
  };

  for await (const row of cursor) {
    seen.add(row._id);
    batch.push(row);
    if (batch.length >= CHUNK) await flush();
  }
  await flush();

  // Customers whose only orders were cancelled drop back to zero.
  const emptied = keys ? keys.filter((k) => !seen.has(k)) : [];
  if (emptied.length) {
    await Customer.updateMany(
      { workspaceId: ws, shop, customerKey: { $in: emptied } },
      { $set: { stats: { ordersCount: 0, totalSpent: 0, aov: 0, codOrders: 0, rtoOrders: 0, returnedOrders: 0, discountedOrders: 0 } }, $unset: { rfm: 1 } },
    );
  }
  return seen.size;
}
