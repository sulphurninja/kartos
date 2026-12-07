import 'server-only';
import { onCommerceEvent } from '@/lib/events';
import { earnForOrder } from './ledger';

/**
 * Retain: points on every order. Registered when lib/events lazily imports
 * this module. Earning is idempotent per order (ledger ref earn:<shop>:<id>),
 * so repeated events never double-credit.
 *
 * Reversals: there is no cancel/refund event yet. The Shopify
 * orders/cancelled and refunds/create webhooks should call
 * reconcileOrderPoints(workspaceId, orderId) from ./ledger after updating
 * the Order; it is idempotent too.
 */
onCommerceEvent(async (e) => {
  if (e.type !== 'order_placed') return;
  await earnForOrder(e.workspaceId, e.orderId);
});
