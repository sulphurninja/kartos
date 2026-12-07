import 'server-only';

/**
 * Commerce events, emitted by ingestion (Shopify webhooks, GoKwik webhooks,
 * courier webhooks) and consumed by the automation engine. One shape for
 * every source keeps journeys source-agnostic: a GoKwik cart and a Shopify
 * checkout enter the same recovery journey.
 */
export type CommerceEvent =
  | { type: 'checkout_abandoned'; workspaceId: string; checkoutId: string; customerKey?: string; phone?: string; email?: string; name?: string; value: number; recoveryUrl?: string; source: string; risk?: string }
  | { type: 'order_placed'; workspaceId: string; orderId: string; customerKey?: string; phone?: string; email?: string; name?: string; value: number; isCod: boolean; isFirst: boolean; checkoutToken?: string; orderName?: string }
  | { type: 'order_fulfilled'; workspaceId: string; orderId: string; customerKey?: string; phone?: string; name?: string; value: number }
  | { type: 'tier_entered'; workspaceId: string; customerKey: string; tier: string; phone?: string; name?: string }
  | { type: 'cod_reply'; workspaceId: string; orderId?: string; phone: string; answer: 'confirm' | 'cancel' };

type Handler = (e: CommerceEvent) => Promise<void>;
const handlers: Handler[] = [];

export function onCommerceEvent(h: Handler) { handlers.push(h); }

/** Run every handler; a failing handler is logged and never blocks the others. */
export async function emit(e: CommerceEvent): Promise<void> {
  // Lazy imports register each module's handlers without an import cycle.
  await Promise.all([
    import('@/lib/automation/handlers'), // Engage: journeys
    import('@/lib/cod/handlers'),        // Convert: COD risk scoring
    import('@/lib/loyalty/handlers'),    // Retain: points on orders
  ]);
  for (const h of handlers) {
    try { await h(e); } catch (err) { console.error(`[events] ${e.type} handler failed`, err); }
  }
}
