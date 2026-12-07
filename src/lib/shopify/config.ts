/**
 * Shopify app config. Kartos is its own Shopify app (its own API key), so
 * nothing here is shared with Zaptick's app.
 */

/** Overridable so we can move versions without a deploy. Shopify supports each for ~12 months. */
export const SHOPIFY_API_VERSION = process.env.SHOPIFY_API_VERSION || '2026-07';

export const SHOPIFY_SCOPES = [
  'read_orders',
  'write_orders',
  'read_all_orders',
  'read_customers',
  'read_products',
  'read_checkouts',
  'read_fulfillments',
  'read_discounts',
  'write_discounts',
] as const;

/**
 * Webhook topics we subscribe to at install (GraphQL enum names). Refunds
 * also fire ORDERS_UPDATED, so there is no separate refunds topic. The three
 * GDPR topics are not subscribable via API; they are set in the app config.
 */
export const WEBHOOK_TOPICS = [
  'ORDERS_CREATE',
  'ORDERS_UPDATED',
  'ORDERS_CANCELLED',
  'ORDERS_FULFILLED',
  'CHECKOUTS_CREATE',
  'CHECKOUTS_UPDATE',
  'PRODUCTS_CREATE',
  'PRODUCTS_UPDATE',
  'PRODUCTS_DELETE',
  'APP_UNINSTALLED',
  'BULK_OPERATIONS_FINISH',
] as const;

export function shopifyConfig() {
  const apiKey = process.env.SHOPIFY_API_KEY;
  const apiSecret = process.env.SHOPIFY_API_SECRET;
  if (!apiKey || !apiSecret) throw new Error('SHOPIFY_API_KEY and SHOPIFY_API_SECRET must be set');
  return { apiKey, apiSecret, scopes: SHOPIFY_SCOPES.join(',') };
}

export function isShopifyConfigured(): boolean {
  return Boolean(process.env.SHOPIFY_API_KEY && process.env.SHOPIFY_API_SECRET);
}

/** Only *.myshopify.com, so a crafted shop param can never redirect us elsewhere. */
const SHOP_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

/** Accepts "acme", "acme.myshopify.com" or a pasted admin URL; returns the canonical domain or null. */
export function normaliseShop(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = input.trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#]/)[0] ?? '';
  if (s.startsWith('admin.shopify.com')) return null;
  if (!s.includes('.')) s = `${s}.myshopify.com`;
  return SHOP_RE.test(s) ? s : null;
}
