/**
 * Pure payload parsers for checkout sources. No I/O, so they are unit-tested
 * directly (see parse.test.ts). Server code lives in ingest.ts / gokwik.ts.
 */
import { customerKeyFor, normaliseEmail, normalisePhone, normalisePincode, numericId, utmFromUrl } from '@/lib/commerce/normalize';
import type { CheckoutStep } from '@/models/Checkout';

export interface ParsedItem { productId: string; variantId?: string; title: string; qty: number; price: number; image?: string }

export interface ParsedCheckout {
  externalId?: string;
  token?: string;
  recoveryUrl?: string;
  phone?: string;
  email?: string;
  name?: string;
  customerKey?: string;
  items: ParsedItem[];
  currency: string;
  subtotal: number;
  discountTotal: number;
  total: number;
  discountCode?: string;
  step: CheckoutStep;
  dropStage?: string;
  providerRisk?: 'low' | 'medium' | 'high' | 'control';
  utm?: { source?: string; medium?: string; campaign?: string };
  address?: { name?: string; line1?: string; line2?: string; city?: string; state?: string; pincode?: string };
  merchantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
  completedAt?: Date;
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | undefined => {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
};
const num = (v: unknown): number | undefined => {
  if (v == null || v === '') return undefined;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[₹,\s]/g, ''));
  return Number.isFinite(n) ? n : undefined;
};
const date = (v: unknown): Date | undefined => {
  if (v == null || v === '') return undefined;
  const d = typeof v === 'number' ? new Date(v < 1e12 ? v * 1000 : v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? undefined : d;
};
const first = <T>(...vals: Array<T | undefined | null>): T | undefined => vals.find((v) => v !== undefined && v !== null && v !== '') ?? undefined;
const joinName = (...parts: unknown[]) => parts.map(str).filter(Boolean).join(' ') || undefined;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Read a value by any of several keys (case and separator insensitive: "Risk Flag" = risk_flag). */
function pick(o: Obj | undefined, ...keys: string[]): unknown {
  if (!o) return undefined;
  for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k];
  const canon = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '');
  const wanted = new Set(keys.map(canon));
  for (const [k, v] of Object.entries(o)) if (wanted.has(canon(k)) && v !== undefined && v !== null && v !== '') return v;
  return undefined;
}

/** Normalise a provider risk label: "High", "HIGH RISK", "medium", "Control"... */
export function parseRiskFlag(v: unknown): ParsedCheckout['providerRisk'] {
  const s = str(v)?.toLowerCase();
  if (!s) return undefined;
  if (/control/.test(s)) return 'control';
  if (/high/.test(s)) return 'high';
  if (/med|moderate/.test(s)) return 'medium';
  if (/low/.test(s)) return 'low';
  return undefined;
}

/** Map a provider stage label to our checkout step. */
export function stepFromStage(stage: string | undefined): CheckoutStep {
  const s = (stage ?? '').toLowerCase();
  if (!s) return 'cart';
  if (/pay|upi|card|wallet|cod|order[\s_-]*summary/.test(s)) return 'payment';
  if (/ship|delivery[\s_-]*(option|method)/.test(s)) return 'shipping';
  if (/address|pincode/.test(s)) return 'address';
  if (/otp|phone|mobile|login|contact|identif|verify/.test(s)) return 'identify';
  return 'cart';
}

function parseItems(raw: unknown): ParsedItem[] {
  const list = Array.isArray(raw) ? raw : [];
  return list.filter(isObj).map((li) => {
    const qty = num(pick(li, 'quantity', 'qty', 'count')) ?? 1;
    const unit = num(pick(li, 'price', 'final_price', 'unit_price', 'selling_price'));
    const line = num(pick(li, 'line_price', 'total_price', 'final_line_price'));
    const img = pick(li, 'image', 'image_url', 'img', 'imageUrl', 'featured_image');
    return {
      productId: str(numericId(pick(li, 'product_id', 'productId'))) ?? '',
      variantId: str(pick(li, 'variant_id', 'variantId', 'id')) ? numericId(pick(li, 'variant_id', 'variantId', 'id')) : undefined,
      title: str(pick(li, 'title', 'name', 'product_name', 'product_title')) ?? 'Item',
      qty: Math.max(1, Math.round(qty)),
      price: round2(unit ?? (line != null ? line / Math.max(1, qty) : 0)),
      image: str(isObj(img) ? pick(img, 'src', 'url') : img),
    };
  });
}

/* ── GoKwik ──────────────────────────────────────────────────────── */

/**
 * GoKwik's abandoned-cart webhook ("Kwik Checkout → Settings → Integrations
 * → Webhooks") has no public schema. The field names below are the ones live
 * GoKwik traffic carries, as read by integrations running on production
 * stores (see parse.test.ts for the reference payloads):
 *
 *   request_id, abc_url (recovery link), checkout_url, created_at (ISO UTC),
 *   drop_stage ("Payment Page", "Address Page", "Payment Pending",
 *   "payment failed"), rto_risk_flag ("High Risk" | "Medium Risk" | "Low Risk"),
 *   is_abandoned, total_price / items_subtotal_price / total_discount
 *   (rupee strings), mkt_source / mkt_medium / mkt_campaign,
 *   items[] { name|title, price, quantity, product_id },
 *   customer { firstname, lastname, phone, email },
 *   address { line1, line2, city, state, pincode }.
 *
 * Seen envelopes: one flat cart, `{ carts: [...] }`, and the older
 * `{ customer, cart: {...} }`. All are accepted.
 */
export interface GokwikParse { carts: ParsedCheckout[]; skipped: string[] }

export function parseGokwikBody(body: unknown): GokwikParse {
  let root: unknown = body;
  if (typeof root === 'string') {
    try { root = JSON.parse(root); } catch { return { carts: [], skipped: ['Body is not JSON'] }; }
  }
  const carts: ParsedCheckout[] = [];
  const skipped: string[] = [];
  const visit = (node: unknown, depth: number) => {
    if (depth > 3 || node == null) return;
    if (Array.isArray(node)) { for (const n of node) visit(n, depth + 1); return; }
    if (!isObj(node)) return;
    // Batch / envelope shapes first. `cart` beside a `customer` is the older single-cart shape, not an envelope.
    for (const k of ['carts', 'abandoned_carts', 'data', 'payload', 'cart']) {
      const inner = node[k];
      if (k === 'cart' && (isObj(node.customer) || looksLikeCart(node))) continue;
      if (Array.isArray(inner) || (isObj(inner) && !looksLikeCart(node))) { visit(inner, depth + 1); return; }
    }
    const r = readGokwikCart(node);
    if ('skip' in r) skipped.push(r.skip); else carts.push(r.cart);
  };
  visit(root, 0);
  if (!carts.length && !skipped.length) skipped.push('No cart found in the payload');
  return { carts, skipped };
}

export function parseGokwikCarts(body: unknown): ParsedCheckout[] {
  return parseGokwikBody(body).carts;
}

function looksLikeCart(o: Obj): boolean {
  return pick(o, 'request_id', 'cart_id', 'abc_url', 'abc_link', 'checkout_url', 'is_abandoned', 'phone', 'mobile', 'total_price', 'cart_value', 'items', 'line_items') !== undefined;
}

const bool = (v: unknown): boolean | undefined => {
  if (typeof v === 'boolean') return v;
  const s = str(v)?.toLowerCase();
  return s === 'true' || s === '1' ? true : s === 'false' || s === '0' ? false : undefined;
};

/**
 * One GoKwik cart object (already unwrapped, or wrapped once in `data`).
 * Returns null when there is nothing to recover: no way to reach the
 * shopper and no link to send them.
 */
export function parseGokwikCart(raw: unknown): ParsedCheckout | null {
  const r = readGokwikCart(raw);
  return 'cart' in r ? r.cart : null;
}

function readGokwikCart(raw: unknown): { cart: ParsedCheckout } | { skip: string } {
  if (!isObj(raw)) return { skip: 'Not a cart object' };
  const top: Obj = isObj(raw.data) && !looksLikeCart(raw) ? raw.data : raw;
  // Older shape: { customer, cart: { abc_url, total_price, drop_stage, items } }.
  const o: Obj = isObj(top.cart) ? { ...top.cart, ...top } : top;
  if (bool(pick(o, 'is_abandoned')) === false) return { skip: 'GoKwik marked the cart as not abandoned' };
  const cust = isObj(o.customer) ? o.customer : isObj(o.customer_details) ? o.customer_details : undefined;
  const addrRaw = first(
    isObj(o.shipping_address) ? o.shipping_address : undefined,
    isObj(o.address) ? o.address : undefined,
    cust && isObj(cust.address) ? cust.address : undefined,
  ) as Obj | undefined;
  const cartObj = isObj(o.cart) ? o.cart : undefined;

  const phone = normalisePhone(str(first(pick(cust, 'phone', 'mobile', 'phone_number'), pick(o, 'phone', 'mobile', 'phone_number', 'customer_phone'), pick(addrRaw, 'phone'))));
  const email = normaliseEmail(first(pick(cust, 'email'), pick(o, 'email', 'customer_email')));
  const name = joinName(first(pick(cust, 'first_name', 'firstname'), pick(o, 'first_name', 'firstname', 'customer_name', 'name')), first(pick(cust, 'last_name', 'lastname'), pick(o, 'last_name', 'lastname')));
  const recoveryUrl = str(first(pick(o, 'abc_url', 'abc_link', 'checkout_url', 'recovery_url', 'cart_url', 'abandoned_checkout_url'), pick(cartObj, 'abc_link', 'checkout_url')));
  const items = parseItems(first(pick(o, 'line_items', 'items', 'products'), pick(cartObj, 'line_items', 'items')));
  const itemsTotal = round2(items.reduce((s, i) => s + i.price * i.qty, 0));
  const total = num(first(pick(o, 'total_price', 'cart_value', 'amount', 'total', 'cart_total', 'order_value'), pick(cartObj, 'total_price', 'cart_value', 'amount'))) ?? itemsTotal;
  const subtotal = num(pick(o, 'items_subtotal_price', 'subtotal_price', 'subtotal', 'items_total')) ?? (itemsTotal || total);
  const discountTotal = num(pick(o, 'total_discount', 'total_discounts', 'discount', 'discount_amount')) ?? 0;
  const dropStage = str(pick(o, 'drop_stage', 'dropStage', 'stage', 'last_stage', 'drop_off_stage'));
  const utmSource = str(pick(o, 'utm_source', 'mkt_source')), utmMedium = str(pick(o, 'utm_medium', 'mkt_medium')), utmCampaign = str(pick(o, 'utm_campaign', 'mkt_campaign'));
  const utm = utmSource || utmMedium || utmCampaign
    ? { source: utmSource, medium: utmMedium, campaign: utmCampaign }
    : (isObj(o.utm) ? { source: str(o.utm.source ?? o.utm.utm_source), medium: str(o.utm.medium ?? o.utm.utm_medium), campaign: str(o.utm.campaign ?? o.utm.utm_campaign) } : utmFromUrl(pick(o, 'landing_page', 'landing_site')));
  const address = addrRaw ? {
    name: joinName(pick(addrRaw, 'first_name', 'name'), pick(addrRaw, 'last_name')),
    line1: str(pick(addrRaw, 'address1', 'address_line1', 'line1', 'address')),
    line2: str(pick(addrRaw, 'address2', 'address_line2', 'line2', 'landmark')),
    city: str(pick(addrRaw, 'city')),
    state: str(pick(addrRaw, 'state', 'province')),
    pincode: normalisePincode(str(pick(addrRaw, 'pincode', 'zip', 'postal_code'))),
  } : (pick(o, 'pincode', 'zip') ? { pincode: normalisePincode(str(pick(o, 'pincode', 'zip'))) } : undefined);

  if (!phone && !email && !recoveryUrl) return { skip: 'No phone, email or recovery link on the cart' };

  return { cart: {
    externalId: str(first(pick(o, 'request_id', 'requestId', 'cart_id', 'cartId', 'id'), pick(cartObj, 'id', 'token'))),
    recoveryUrl,
    phone,
    email,
    name,
    customerKey: customerKeyFor({ phone, email }),
    items,
    currency: str(pick(o, 'currency')) ?? 'INR',
    subtotal: round2(subtotal),
    discountTotal: round2(discountTotal),
    total: round2(total),
    discountCode: str(pick(o, 'discount_code', 'coupon_code', 'coupon'))?.toUpperCase(),
    step: stepFromStage(dropStage),
    dropStage,
    providerRisk: parseRiskFlag(first(pick(o, 'rto_risk_flag', 'risk_flag', 'Risk Flag', 'rto_risk', 'risk'), pick(cust, 'rto_risk_flag', 'risk_flag'))),
    utm: utm && (utm.source || utm.medium || utm.campaign) ? utm : undefined,
    address,
    merchantId: str(pick(o, 'merchant_id', 'merchantId', 'mid')),
    createdAt: date(pick(o, 'created_at', 'createdAt', 'timestamp', 'dropped_at')),
  } };
}

/** Keep stored raw payloads small: drop anything past `max` characters of JSON. */
export function capRaw(raw: unknown, max = 8000): unknown {
  try {
    const s = JSON.stringify(raw);
    if (s === undefined) return undefined;
    return s.length <= max ? JSON.parse(s) : { truncated: true, size: s.length, head: s.slice(0, max) };
  } catch {
    return undefined;
  }
}

/* ── Shopify (checkouts/create, checkouts/update REST webhooks) ──── */

export function parseShopifyCheckout(p: Record<string, any>): ParsedCheckout & { token?: string } {
  const c = isObj(p.customer) ? (p.customer as Obj) : undefined;
  const ship = isObj(p.shipping_address) ? (p.shipping_address as Obj) : undefined;
  const bill = isObj(p.billing_address) ? (p.billing_address as Obj) : undefined;
  const phone = normalisePhone(str(first(p.phone, pick(c, 'phone'), pick(ship, 'phone'), pick(bill, 'phone'))));
  const email = normaliseEmail(first(p.email, p.contact_email, pick(c, 'email')));
  const shopifyId = c ? str(numericId(c.admin_graphql_api_id ?? c.id)) : undefined;
  const name = joinName(pick(c, 'first_name'), pick(c, 'last_name')) ?? str(pick(ship, 'name')) ?? joinName(pick(ship, 'first_name'), pick(ship, 'last_name'));
  const items = parseItems(p.line_items).map((i) => ({ ...i, variantId: i.variantId }));
  const hasShippingLine = Array.isArray(p.shipping_lines) ? p.shipping_lines.length > 0 : isObj(p.shipping_line);
  const step: CheckoutStep = p.gateway || p.payment_gateway ? 'payment'
    : hasShippingLine ? 'shipping'
    : ship && str(ship.address1) ? 'address'
    : phone || email ? 'identify' : 'cart';
  const codes = Array.isArray(p.discount_codes) ? p.discount_codes : [];
  return {
    token: str(p.token),
    externalId: str(numericId(p.admin_graphql_api_id ?? p.id)),
    recoveryUrl: str(p.abandoned_checkout_url),
    phone,
    email,
    name,
    customerKey: customerKeyFor({ shopifyId, phone, email }),
    items,
    currency: str(p.presentment_currency) ?? str(p.currency) ?? 'INR',
    subtotal: num(p.subtotal_price) ?? 0,
    discountTotal: num(p.total_discounts) ?? 0,
    total: num(p.total_price) ?? 0,
    discountCode: str(isObj(codes[0]) ? (codes[0] as Obj).code : undefined)?.toUpperCase(),
    step,
    utm: utmFromUrl(p.landing_site),
    address: ship ? {
      name: str(ship.name),
      line1: str(ship.address1),
      line2: str(ship.address2),
      city: str(ship.city),
      state: str(ship.province),
      pincode: normalisePincode(ship.zip),
    } : undefined,
    createdAt: date(p.created_at),
    updatedAt: date(p.updated_at),
    completedAt: date(p.completed_at),
  };
}
