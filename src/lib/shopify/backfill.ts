import { dbConnect } from '@/lib/db';
import Store, { type IStore } from '@/models/Store';
import { fromGraphQLOrder, type OrderInput } from '@/lib/commerce/normalize';
import { ingestOrders, rebuildCustomerStats } from '@/lib/commerce/ingest';
import { refreshRfm } from '@/lib/commerce/refresh';
import { adminGraphQL, assertNoUserErrors } from './admin';

/**
 * Full order history import via a Shopify bulk operation: Shopify exports
 * every order to a JSONL file, we stream it through the normal ingest path.
 * Line items come out as separate JSONL rows carrying `__parentId`, always
 * after their order, so an order is complete once the next order starts.
 */
const ORDERS_EXPORT = `{
  orders(sortKey: CREATED_AT) {
    edges { node {
      id createdAt cancelledAt
      displayFinancialStatus displayFulfillmentStatus
      totalPriceSet { shopMoney { amount currencyCode } }
      subtotalPriceSet { shopMoney { amount currencyCode } }
      totalDiscountsSet { shopMoney { amount currencyCode } }
      totalRefundedSet { shopMoney { amount currencyCode } }
      paymentGatewayNames currentSubtotalLineItemsQuantity
      email phone tags sourceName discountCodes
      customAttributes { key value }
      customer { id email phone firstName lastName }
      shippingAddress { phone name zip city province address1 address2 }
      customerJourneySummary { firstVisit { landingPage } }
      lineItems { edges { node {
        title quantity sku
        product { id } variant { id }
        originalUnitPriceSet { shopMoney { amount } }
      } } }
    } }
  }
}`;

const lineItemFrom = (l: Record<string, any>) => ({
  productId: l.product?.id ? String(l.product.id).split('/').pop() : undefined,
  variantId: l.variant?.id ? String(l.variant.id).split('/').pop() : undefined,
  title: String(l.title ?? 'Item'),
  qty: Number(l.quantity) || 0,
  price: Number(l.originalUnitPriceSet?.shopMoney?.amount) || 0,
  sku: l.sku || undefined,
});

export async function startBackfill(shop: string): Promise<string> {
  const data = await adminGraphQL<{
    bulkOperationRunQuery: { bulkOperation: { id: string } | null; userErrors: Array<{ message: string }> };
  }>(
    shop,
    `mutation RunExport($query: String!) {
      bulkOperationRunQuery(query: $query) { bulkOperation { id } userErrors { field message } }
    }`,
    { query: ORDERS_EXPORT },
  );
  assertNoUserErrors(data.bulkOperationRunQuery, 'bulkOperationRunQuery');
  const id = data.bulkOperationRunQuery.bulkOperation!.id;

  await dbConnect();
  await Store.updateOne(
    { shop },
    { $set: { sync: { status: 'running', bulkOperationId: id, startedAt: new Date(), ordersImported: 0 } } },
  );
  return id;
}

interface BulkOp {
  id: string;
  status: 'CREATED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELED' | 'CANCELING' | 'EXPIRED';
  url: string | null;
  errorCode: string | null;
  objectCount: string;
}

async function getBulkOp(shop: string, id: string): Promise<BulkOp | null> {
  const data = await adminGraphQL<{ node: BulkOp | null }>(
    shop,
    `query Op($id: ID!) { node(id: $id) { ... on BulkOperation { id status url errorCode objectCount } } }`,
    { id },
  );
  return data.node;
}

/** Stream a JSONL url line by line without buffering the whole file. */
async function* jsonl(url: string): AsyncGenerator<Record<string, unknown>> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Export download failed: ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    buf += decoder.decode(value, { stream: !done });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) yield JSON.parse(line);
    }
    if (done) break;
  }
  if (buf.trim()) yield JSON.parse(buf);
}

/**
 * If the store's export has finished, import it. Safe to call from both the
 * BULK_OPERATIONS_FINISH webhook and the status poll: an atomic claim makes
 * sure only one caller imports.
 */
export async function importBackfillIfReady(store: Pick<IStore, 'shop' | 'workspaceId' | 'sync'>): Promise<'not-ready' | 'claimed-elsewhere' | 'imported' | 'failed'> {
  const opId = store.sync?.bulkOperationId;
  if (store.sync?.status !== 'running' || !opId) return 'claimed-elsewhere';

  const op = await getBulkOp(store.shop, opId);
  if (!op || op.status === 'CREATED' || op.status === 'RUNNING' || op.status === 'CANCELING') return 'not-ready';

  await dbConnect();
  const claimed = await Store.findOneAndUpdate(
    { shop: store.shop, 'sync.status': 'running', 'sync.bulkOperationId': opId },
    { $set: { 'sync.status': 'importing' } },
  );
  if (!claimed) return 'claimed-elsewhere';

  const workspaceId = String(store.workspaceId);
  try {
    if (op.status !== 'COMPLETED') throw new Error(`Export ${op.status.toLowerCase()}${op.errorCode ? ` (${op.errorCode})` : ''}`);

    let imported = 0;
    if (op.url) {
      // A store with no orders has no file.
      let batch: OrderInput[] = [];
      for await (const line of jsonl(op.url)) {
        if (line.__parentId) {
          const parent = batch[batch.length - 1];
          if (parent) (parent.lineItems ??= []).push(lineItemFrom(line as Record<string, any>));
          continue;
        }
        // Flush before starting a new order so the previous one keeps all its line items.
        if (batch.length >= 1000) {
          const done = batch;
          batch = [];
          await ingestOrders(workspaceId, store.shop, done);
          imported += done.length;
          await Store.updateOne({ shop: store.shop }, { $set: { 'sync.ordersImported': imported } });
        }
        batch.push(fromGraphQLOrder(line));
      }
      if (batch.length) {
        await ingestOrders(workspaceId, store.shop, batch);
        imported += batch.length;
      }
    }

    await rebuildCustomerStats(workspaceId, store.shop);
    await refreshRfm(workspaceId, store.shop, true);
    await Store.updateOne(
      { shop: store.shop },
      { $set: { 'sync.status': 'done', 'sync.finishedAt': new Date(), 'sync.ordersImported': imported }, $unset: { 'sync.error': 1 } },
    );
    return 'imported';
  } catch (err) {
    await Store.updateOne(
      { shop: store.shop },
      { $set: { 'sync.status': 'failed', 'sync.finishedAt': new Date(), 'sync.error': err instanceof Error ? err.message : String(err) } },
    );
    console.error(`[backfill] ${store.shop} failed`, err);
    return 'failed';
  }
}
