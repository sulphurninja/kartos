/**
 * Storefront pixel: the batch format the Shopify custom pixel sends, its
 * validation, and the mapping into TrackedEvent rows. Pure, no I/O.
 */
import { z } from 'zod';
import { normaliseEmail, normalisePhone, numericId } from '@/lib/commerce/normalize';
import type { EventType } from '@/models/TrackedEvent';

export const SHOPIFY_EVENTS = [
  'page_viewed', 'product_viewed', 'product_added_to_cart', 'search_submitted',
  'checkout_started', 'checkout_contact_info_submitted', 'checkout_completed',
] as const;
export type ShopifyEventName = (typeof SHOPIFY_EVENTS)[number];

const TYPE_MAP: Record<ShopifyEventName, EventType> = {
  page_viewed: 'page_view',
  product_viewed: 'product_view',
  product_added_to_cart: 'add_to_cart',
  search_submitted: 'search',
  checkout_started: 'checkout_started',
  checkout_contact_info_submitted: 'checkout_step',
  checkout_completed: 'order_placed',
};

const s = (max: number) => z.string().max(max);
const id = z.union([z.string().max(120), z.number()]).transform((v) => String(v));
const money = z.number().finite().nonnegative().max(1e9);

export const PixelEvent = z.object({
  id: s(120),
  name: z.enum(SHOPIFY_EVENTS),
  ts: z.union([z.string().max(40), z.number()]),
  cid: s(120).min(1),
  sid: s(120).optional(),
  url: s(2048).optional(),
  ref: s(2048).optional(),
  ua: s(512).optional(),
  product: z.object({ id: id.optional(), variantId: id.optional(), title: s(300).optional(), price: money.optional(), type: s(120).optional() }).optional(),
  qty: z.number().int().min(0).max(10_000).optional(),
  query: s(200).optional(),
  checkout: z.object({
    token: s(200).optional(), orderId: id.optional(), total: money.optional(), currency: s(8).optional(),
    email: s(254).optional(), phone: s(40).optional(), customerId: id.optional(), items: z.number().int().min(0).max(10_000).optional(),
  }).optional(),
});
export type PixelEvent = z.infer<typeof PixelEvent>;

export const PixelBatch = z.object({
  k: s(200).min(8),
  e: z.array(PixelEvent).min(1).max(50),
});

export function deviceFromUa(ua?: string): 'mobile' | 'desktop' | 'tablet' | undefined {
  if (!ua) return undefined;
  if (/ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))/i.test(ua)) return 'tablet';
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile|wpdesktop/i.test(ua)) return 'mobile';
  return 'desktop';
}

function safeUrl(u?: string): URL | undefined {
  if (!u) return undefined;
  try { return new URL(u); } catch { return undefined; }
}

const clean = (v: string | null | undefined, max = 120) => (v ? v.trim().slice(0, max) || undefined : undefined);

/** Stable per-store customer key, same scheme as orders: Shopify id, else phone, else email. */
export function customerKeyFrom(c: PixelEvent['checkout']): string | undefined {
  if (!c) return undefined;
  if (c.customerId) { const n = numericId(c.customerId); if (/^\d+$/.test(n)) return `sc:${n}`; }
  const phone = normalisePhone(c.phone);
  if (phone) return `ph:${phone}`;
  const email = normaliseEmail(c.email);
  if (email) return `em:${email}`;
  return undefined;
}

const IST_MS = 330 * 60_000;

export interface MappedEvent {
  shop: string;
  anonId: string;
  sessionId: string;
  eventId: string;
  customerKey?: string;
  type: EventType;
  props?: Record<string, unknown>;
  url?: string;
  path?: string;
  referrer?: string;
  referrerHost?: string;
  source: string;
  utm?: { source?: string; medium?: string; campaign?: string };
  device?: 'mobile' | 'desktop' | 'tablet';
  ts: Date;
}

/**
 * One pixel event → a TrackedEvent row. Timestamps from the browser are
 * clamped to [now − 1 day, now] so a wrong clock can't poison reports.
 * Referrer query strings are dropped; contact details are reduced to the
 * customer key and never stored as props.
 */
export function mapEvent(e: PixelEvent, shop: string, now = new Date()): MappedEvent {
  const url = safeUrl(e.url);
  const ref = safeUrl(e.ref);
  const tsRaw = typeof e.ts === 'number' ? new Date(e.ts) : new Date(e.ts);
  const ts = Number.isNaN(tsRaw.getTime()) || tsRaw > now || tsRaw.getTime() < now.getTime() - 86_400_000 ? now : tsRaw;

  const utm = url ? {
    source: clean(url.searchParams.get('utm_source'))?.toLowerCase(),
    medium: clean(url.searchParams.get('utm_medium'))?.toLowerCase(),
    campaign: clean(url.searchParams.get('utm_campaign'), 200),
  } : undefined;
  const hasUtm = !!(utm?.source || utm?.medium || utm?.campaign);
  const strip = (h: string) => h.toLowerCase().replace(/^www\./, '');
  const ownHosts = new Set([strip(shop), url ? strip(url.hostname) : '']);
  const refHost = ref && /^https?:$/.test(ref.protocol) && !ownHosts.has(strip(ref.hostname)) && !/(^|\.)shopify\.com$|shopifycs\.com$/.test(ref.hostname) ? strip(ref.hostname) : undefined;

  const props: Record<string, unknown> = {};
  if (e.product) {
    if (e.product.id) props.productId = numericId(e.product.id);
    if (e.product.variantId) props.variantId = numericId(e.product.variantId);
    if (e.product.title) props.title = e.product.title;
    if (e.product.price != null) props.price = e.product.price;
    if (e.product.type) props.productType = e.product.type;
  }
  if (e.qty != null) props.qty = e.qty;
  if (e.query) props.query = e.query;
  if (e.checkout) {
    if (e.checkout.token) props.checkoutToken = e.checkout.token;
    if (e.checkout.orderId) props.orderId = numericId(e.checkout.orderId);
    if (e.checkout.total != null) props.total = e.checkout.total;
    if (e.checkout.currency) props.currency = e.checkout.currency;
    if (e.checkout.items != null) props.items = e.checkout.items;
  }
  if (e.name === 'checkout_contact_info_submitted') props.step = 'contact_info';

  const day = new Date(ts.getTime() + IST_MS).toISOString().slice(0, 10);
  return {
    shop,
    anonId: e.cid,
    sessionId: e.sid || `${e.cid}:${day}`,
    eventId: e.id,
    customerKey: customerKeyFrom(e.checkout),
    type: TYPE_MAP[e.name],
    props: Object.keys(props).length ? props : undefined,
    url: url ? `${url.origin}${url.pathname}${url.search}`.slice(0, 2048) : undefined,
    path: url?.pathname.slice(0, 512),
    referrer: ref ? `${ref.origin}${ref.pathname}`.slice(0, 1024) : undefined,
    referrerHost: refHost,
    source: utm?.source || refHost || (hasUtm ? 'unknown' : 'direct'),
    utm: hasUtm ? utm : undefined,
    device: deviceFromUa(e.ua),
    ts,
  };
}

/* ── Rate limiting ─────────────────────────────────────────────── */

/**
 * A fixed-window counter per key. In-memory, so it is per instance: cheap
 * protection against a runaway or abusive client, not a global quota.
 */
export class WindowLimiter {
  private hits = new Map<string, { n: number; reset: number }>();
  constructor(private limit: number, private windowMs: number, private maxKeys = 50_000) {}
  take(key: string, n = 1, now = Date.now()): boolean {
    let h = this.hits.get(key);
    if (!h || h.reset <= now) {
      if (this.hits.size >= this.maxKeys) this.sweep(now);
      h = { n: 0, reset: now + this.windowMs };
      this.hits.set(key, h);
    }
    if (h.n + n > this.limit) return false;
    h.n += n;
    return true;
  }
  private sweep(now: number) {
    for (const [k, v] of this.hits) if (v.reset <= now) this.hits.delete(k);
    if (this.hits.size >= this.maxKeys) this.hits.clear();
  }
}
