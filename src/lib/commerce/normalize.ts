/**
 * Shopify sends orders in two shapes: REST JSON in webhooks and GraphQL in
 * bulk exports. Both map into OrderInput here so the rest of the pipeline
 * has exactly one shape to deal with. Pure functions, no I/O.
 */

export interface OrderInput {
  orderId: string;
  placedAt: Date;
  cancelledAt?: Date;
  currency: string;
  /** Gross order total, before refunds. */
  total: number;
  subtotal?: number;
  discountTotal: number;
  refundedTotal: number;
  paymentMethod: 'cod' | 'prepaid' | 'unknown';
  financialStatus?: string;
  fulfillmentStatus?: string;
  itemCount: number;
  customer?: { shopifyId?: string; email?: string; phone?: string; name?: string };
  utm?: { source?: string; medium?: string; campaign?: string };
  shipping?: OrderShipping;
  lineItems?: OrderLineItem[];
  discountCodes?: string[];
  tags?: string[];
  /** Which checkout took the order (GoKwik, Shiprocket, native Shopify...). */
  checkoutProvider?: CheckoutProvider;
  /** RTO risk the checkout attached to the order, if any (GoKwik and friends). */
  providerRisk?: 'low' | 'medium' | 'high';
  /** Shopify checkout token, to join orders back to abandoned checkouts. */
  checkoutToken?: string;
  /** RTO evidence on the order itself (tags such as "RTO"). */
  rto?: boolean;
}

export interface OrderShipping { pincode?: string; city?: string; state?: string; address1?: string; address2?: string }
export interface OrderLineItem { productId?: string; variantId?: string; title: string; qty: number; price: number; sku?: string }
export type CheckoutProvider = 'gokwik' | 'shiprocket' | 'razorpay_magic' | 'shopflo' | 'simpl' | 'shopify' | 'other';

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};
const date = (v: unknown): Date | undefined => {
  if (!v) return undefined;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? undefined : d;
};
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** "gid://shopify/Order/123" or 123 -> "123". */
export function numericId(id: unknown): string {
  const s = String(id ?? '');
  const i = s.lastIndexOf('/');
  return i >= 0 ? s.slice(i + 1) : s;
}

/**
 * Normalise to E.164. Bare 10-digit numbers are assumed Indian (+91), the
 * dominant case for our merchants. Returns undefined for anything too short
 * to be a real number.
 */
export function normalisePhone(raw: unknown, defaultCountry = '91'): string | undefined {
  const s = str(raw);
  if (!s) return undefined;
  const plus = s.startsWith('+');
  let digits = s.replace(/\D/g, '');
  if (!plus) {
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    if (digits.length === 10) digits = defaultCountry + digits;
  }
  return digits.length >= 10 && digits.length <= 15 ? `+${digits}` : undefined;
}

export function normaliseEmail(raw: unknown): string | undefined {
  const s = str(raw)?.toLowerCase();
  return s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : undefined;
}

const COD_RE = /\bcod\b|cash[\s_-]*on[\s_-]*delivery/i;

export function paymentMethodFrom(gateways: unknown, financialStatus?: string): OrderInput['paymentMethod'] {
  const list = Array.isArray(gateways) ? gateways.map(String) : [];
  if (list.some((g) => COD_RE.test(g))) return 'cod';
  const fs = (financialStatus ?? '').toLowerCase();
  if (list.length && (fs === 'paid' || fs === 'partially_refunded' || fs === 'refunded')) return 'prepaid';
  return 'unknown';
}

export function utmFromUrl(url: unknown): OrderInput['utm'] {
  const s = str(url);
  if (!s) return undefined;
  try {
    const u = new URL(s, 'https://shop.invalid');
    const utm = {
      source: u.searchParams.get('utm_source') ?? undefined,
      medium: u.searchParams.get('utm_medium') ?? undefined,
      campaign: u.searchParams.get('utm_campaign') ?? undefined,
    };
    return utm.source || utm.medium || utm.campaign ? utm : undefined;
  } catch {
    return undefined;
  }
}

/** Stable per-store customer id: Shopify id, else phone, else email. */
export function customerKeyFor(c: OrderInput['customer']): string | undefined {
  if (!c) return undefined;
  if (c.shopifyId) return `sc:${c.shopifyId}`;
  if (c.phone) return `ph:${c.phone}`;
  if (c.email) return `em:${c.email}`;
  return undefined;
}

const joinName = (...parts: unknown[]) => parts.map(str).filter(Boolean).join(' ') || undefined;

/** Indian pincodes are six digits; anything else is kept only if it looks like a postcode. */
export function normalisePincode(raw: unknown): string | undefined {
  const s = str(raw)?.replace(/\s+/g, '');
  if (!s) return undefined;
  return /^[1-9]\d{5}$/.test(s) ? s : /^[A-Za-z0-9-]{3,10}$/.test(s) ? s.toUpperCase() : undefined;
}

/** Shopify tags arrive as "a, b, c" (REST) or ["a","b"] (GraphQL). */
export function parseTags(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw.map(String) : typeof raw === 'string' ? raw.split(',') : [];
  return [...new Set(list.map((t) => t.trim()).filter(Boolean))];
}

type Attr = { name?: unknown; key?: unknown; value?: unknown };
const attrList = (raw: unknown): Array<{ name: string; value: string }> =>
  (Array.isArray(raw) ? (raw as Attr[]) : []).map((a) => ({ name: String(a.name ?? a.key ?? ''), value: String(a.value ?? '') }));

const PROVIDERS: Array<[CheckoutProvider, RegExp]> = [
  ['gokwik', /go\s*kwik|kwik[\s_-]*(checkout|cod|pass)/i],
  ['shiprocket', /shiprocket|fastrr/i],
  ['razorpay_magic', /magic[\s_-]*checkout|razorpay[\s_-]*magic/i],
  ['shopflo', /shopflo/i],
  ['simpl', /\bsimpl\b/i],
];

/**
 * Third-party checkouts (GoKwik above all) create Shopify orders with their
 * own gateway names, tags and note attributes. Reading those lets us
 * attribute orders and RTO to the checkout without any extra integration.
 */
export function detectCheckout(input: { gateways?: unknown; tags?: string[]; attributes?: unknown; sourceName?: unknown }): {
  provider: CheckoutProvider; risk?: 'low' | 'medium' | 'high';
} {
  const attrs = attrList(input.attributes);
  const hay = [
    ...(Array.isArray(input.gateways) ? input.gateways.map(String) : []),
    ...(input.tags ?? []),
    ...attrs.map((a) => `${a.name} ${a.value}`),
    String(input.sourceName ?? ''),
  ].join(' | ');
  const provider = PROVIDERS.find(([, re]) => re.test(hay))?.[0] ?? (hay.trim() ? 'shopify' : 'other');

  // Risk: an attribute named like "gokwik_risk_flag" / "rto_risk", or a tag like "High Risk".
  const riskText = [
    ...attrs.filter((a) => /risk/i.test(a.name)).map((a) => a.value),
    ...(input.tags ?? []).filter((t) => /risk/i.test(t)),
  ].join(' ').toLowerCase();
  const risk = /high/.test(riskText) ? 'high' : /medium|moderate/.test(riskText) ? 'medium' : /low/.test(riskText) ? 'low' : undefined;
  return { provider, risk };
}

/** Courier and checkout tools mark returned parcels with tags like "RTO" or "rto_delivered". */
export function isRtoTagged(tags: string[]): boolean {
  return tags.some((t) => /(^|[\s_-])rto([\s_-]|$)|return[\s_-]*to[\s_-]*origin/i.test(t));
}

/* ── REST (webhooks) ───────────────────────────────────────────── */

// Loose type: webhook payloads are large and we only read a few fields.
type Rest = Record<string, any>;

export function fromWebhookOrder(o: Rest): OrderInput {
  const refunded = (Array.isArray(o.refunds) ? o.refunds : [])
    .flatMap((r: Rest) => (Array.isArray(r.transactions) ? r.transactions : []))
    .filter((t: Rest) => t.kind === 'refund' && (t.status ?? 'success') === 'success')
    .reduce((s: number, t: Rest) => s + num(t.amount), 0);
  const c = o.customer as Rest | undefined;
  const phone = normalisePhone(c?.phone ?? o.phone ?? o.shipping_address?.phone ?? o.billing_address?.phone);
  const email = normaliseEmail(c?.email ?? o.email ?? o.contact_email);
  const name = joinName(c?.first_name, c?.last_name) ?? str(o.shipping_address?.name) ?? str(o.billing_address?.name);

  // REST ids can exceed 2^53 and lose precision in JSON.parse; the gid string is exact.
  const customerId = c ? numericId(c.admin_graphql_api_id ?? c.id) : undefined;
  const tags = parseTags(o.tags);
  const ship = (o.shipping_address ?? o.billing_address) as Rest | undefined;
  const checkout = detectCheckout({ gateways: o.payment_gateway_names, tags, attributes: o.note_attributes, sourceName: o.source_name });

  return {
    orderId: numericId(o.admin_graphql_api_id ?? o.id),
    placedAt: date(o.created_at) ?? new Date(),
    cancelledAt: date(o.cancelled_at),
    currency: str(o.currency) ?? 'INR',
    total: num(o.total_price),
    subtotal: o.subtotal_price != null ? num(o.subtotal_price) : undefined,
    discountTotal: num(o.total_discounts),
    refundedTotal: refunded,
    paymentMethod: paymentMethodFrom(o.payment_gateway_names, o.financial_status),
    financialStatus: str(o.financial_status),
    fulfillmentStatus: str(o.fulfillment_status) ?? 'unfulfilled',
    itemCount: (Array.isArray(o.line_items) ? o.line_items : []).reduce((s: number, li: Rest) => s + num(li.quantity), 0),
    customer: customerId || phone || email ? { shopifyId: customerId || undefined, email, phone, name } : undefined,
    utm: utmFromUrl(o.landing_site),
    shipping: ship ? { pincode: normalisePincode(ship.zip), city: str(ship.city), state: str(ship.province), address1: str(ship.address1), address2: str(ship.address2) } : undefined,
    lineItems: (Array.isArray(o.line_items) ? o.line_items : []).map((li: Rest) => ({
      productId: li.product_id != null ? numericId(li.product_id) : undefined,
      variantId: li.variant_id != null ? numericId(li.variant_id) : undefined,
      title: str(li.title) ?? str(li.name) ?? 'Item',
      qty: num(li.quantity),
      price: num(li.price),
      sku: str(li.sku),
    })),
    discountCodes: (Array.isArray(o.discount_codes) ? o.discount_codes : []).map((d: Rest) => str(d.code)).filter(Boolean) as string[],
    tags,
    checkoutProvider: checkout.provider,
    providerRisk: checkout.risk,
    checkoutToken: str(o.checkout_token),
    rto: isRtoTagged(tags) || undefined,
  };
}

/* ── GraphQL (bulk export) ─────────────────────────────────────── */

type Gql = Record<string, any>;
const money = (set: Gql | undefined) => num(set?.shopMoney?.amount);

export function fromGraphQLOrder(o: Gql): OrderInput {
  const c = o.customer as Gql | undefined;
  const phone = normalisePhone(c?.phone ?? o.phone ?? o.shippingAddress?.phone);
  const email = normaliseEmail(c?.email ?? o.email);
  const name = joinName(c?.firstName, c?.lastName) ?? str(o.shippingAddress?.name);
  const fs = str(o.displayFinancialStatus)?.toLowerCase();
  const tags = parseTags(o.tags);
  const ship = o.shippingAddress as Gql | undefined;
  const checkout = detectCheckout({ gateways: o.paymentGatewayNames, tags, attributes: o.customAttributes, sourceName: o.sourceName });

  return {
    orderId: numericId(o.id),
    placedAt: date(o.createdAt) ?? new Date(),
    cancelledAt: date(o.cancelledAt),
    currency: str(o.totalPriceSet?.shopMoney?.currencyCode) ?? 'INR',
    total: money(o.totalPriceSet),
    subtotal: o.subtotalPriceSet ? money(o.subtotalPriceSet) : undefined,
    discountTotal: money(o.totalDiscountsSet),
    refundedTotal: money(o.totalRefundedSet),
    paymentMethod: paymentMethodFrom(o.paymentGatewayNames, fs),
    financialStatus: fs,
    fulfillmentStatus: str(o.displayFulfillmentStatus)?.toLowerCase(),
    itemCount: num(o.currentSubtotalLineItemsQuantity),
    customer: c?.id || phone || email ? { shopifyId: c?.id ? numericId(c.id) : undefined, email, phone, name } : undefined,
    utm: utmFromUrl(o.customerJourneySummary?.firstVisit?.landingPage),
    shipping: ship ? { pincode: normalisePincode(ship.zip), city: str(ship.city), state: str(ship.province), address1: str(ship.address1), address2: str(ship.address2) } : undefined,
    discountCodes: Array.isArray(o.discountCodes) ? o.discountCodes.map(String) : undefined,
    tags,
    checkoutProvider: checkout.provider,
    providerRisk: checkout.risk,
    rto: isRtoTagged(tags) || undefined,
  };
}
