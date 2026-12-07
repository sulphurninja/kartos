import 'server-only';
import { adminGraphQL, assertNoUserErrors, ShopifyError } from '@/lib/shopify/admin';

/** Tags Kartos writes on Shopify orders, so merchants and 3PL rules can act on them. */
export const TAG_HIGH_RISK = 'kartos-high-risk';
export const TAG_CONFIRMED = 'kartos-cod-confirmed';
export const TAG_CANCELLED = 'kartos-cod-cancelled';
export const TAG_NO_RESPONSE = 'kartos-cod-no-response';

const orderGid = (orderId: string) => (orderId.startsWith('gid://') ? orderId : `gid://shopify/Order/${orderId}`);

const TAGS_ADD = /* GraphQL */ `
  mutation KartosTagsAdd($id: ID!, $tags: [String!]!) {
    tagsAdd(id: $id, tags: $tags) { node { id } userErrors { field message } }
  }`;

const TAGS_REMOVE = /* GraphQL */ `
  mutation KartosTagsRemove($id: ID!, $tags: [String!]!) {
    tagsRemove(id: $id, tags: $tags) { node { id } userErrors { field message } }
  }`;

// API 2026-07: `refund: Boolean` is deprecated in favour of refundMethod; omitting
// refundMethod means no refund (COD orders have nothing captured anyway).
// `userErrors` on this payload is deprecated; read orderCancelUserErrors.
const ORDER_CANCEL = /* GraphQL */ `
  mutation KartosOrderCancel($orderId: ID!, $reason: OrderCancelReason!, $restock: Boolean!, $notifyCustomer: Boolean, $staffNote: String) {
    orderCancel(orderId: $orderId, reason: $reason, restock: $restock, notifyCustomer: $notifyCustomer, staffNote: $staffNote) {
      job { id done }
      orderCancelUserErrors { field message code }
    }
  }`;

type UserErrors = { userErrors?: Array<{ message: string }> };

export async function tagOrder(shop: string, orderId: string, tags: string[]): Promise<void> {
  const data = await adminGraphQL<{ tagsAdd: UserErrors | null }>(shop, TAGS_ADD, { id: orderGid(orderId), tags });
  assertNoUserErrors(data.tagsAdd, 'Could not tag the order in Shopify');
}

export async function untagOrder(shop: string, orderId: string, tags: string[]): Promise<void> {
  const data = await adminGraphQL<{ tagsRemove: UserErrors | null }>(shop, TAGS_REMOVE, { id: orderGid(orderId), tags });
  assertNoUserErrors(data.tagsRemove, 'Could not untag the order in Shopify');
}

/** Cancel as the customer's choice: restock, no refund, no Shopify email (we already messaged them). */
export async function cancelShopifyOrder(shop: string, orderId: string, staffNote: string): Promise<void> {
  const data = await adminGraphQL<{ orderCancel: { orderCancelUserErrors?: Array<{ message: string; code?: string }> } | null }>(shop, ORDER_CANCEL, {
    orderId: orderGid(orderId),
    reason: 'CUSTOMER',
    restock: true,
    notifyCustomer: false,
    staffNote: staffNote.slice(0, 255),
  });
  const errs = data.orderCancel?.orderCancelUserErrors ?? [];
  if (errs.length) throw new ShopifyError(`Shopify would not cancel the order: ${errs.map((e) => e.message).join('; ')}`);
}

/** Shopify failures as one readable line, for the order row and the audit log. */
export function shopifyErrorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/401|403|access token|scope/i.test(msg)) return 'Shopify refused the change. Reconnect the store to grant order access.';
  return msg.slice(0, 300);
}
