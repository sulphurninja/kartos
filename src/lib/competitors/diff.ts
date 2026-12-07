/**
 * Pure competitor catalogue logic: parse Shopify's public /products.json,
 * diff two snapshots into events, and compute catalogue stats. No I/O.
 */

export interface SnapshotProduct {
  id: string;
  title: string;
  handle: string;
  productType?: string;
  minPrice: number;
  maxPrice: number;
  /** Highest compare-at price above the selling price, when the product is on sale. */
  compareAt?: number;
  available: boolean;
  image?: string;
  createdAt?: string;
}

export type EventKind =
  | 'new_product' | 'price_drop' | 'price_increase' | 'sale_started' | 'sale_ended'
  | 'out_of_stock' | 'back_in_stock' | 'removed';

export const EVENT_KINDS: EventKind[] = ['new_product', 'price_drop', 'price_increase', 'sale_started', 'sale_ended', 'out_of_stock', 'back_in_stock', 'removed'];

export interface DiffEvent {
  kind: EventKind;
  productId: string;
  handle: string;
  title: string;
  image?: string;
  productType?: string;
  before?: number;
  after?: number;
  /** Fractional change for price moves (−0.2 = 20% cheaper). */
  change?: number;
}

type Raw = Record<string, unknown>;
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : undefined;
};
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** One product from /products.json into a snapshot row. Returns null for junk. */
export function parseProduct(p: Raw): SnapshotProduct | null {
  const id = p.id != null ? String(p.id) : undefined;
  const title = str(p.title);
  if (!id || !title) return null;
  const variants = (Array.isArray(p.variants) ? p.variants : []) as Raw[];
  const prices = variants.map((v) => num(v.price)).filter((n): n is number => n != null && n >= 0);
  if (!prices.length) return null;
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  // On sale if any variant's compare_at is above its own price.
  const compares = variants
    .map((v) => ({ price: num(v.price), cmp: num(v.compare_at_price) }))
    .filter((v): v is { price: number; cmp: number } => v.price != null && v.cmp != null && v.cmp > v.price)
    .map((v) => v.cmp);
  const images = (Array.isArray(p.images) ? p.images : []) as Raw[];
  return {
    id,
    title,
    handle: str(p.handle) ?? id,
    productType: str(p.product_type),
    minPrice,
    maxPrice,
    compareAt: compares.length ? Math.max(...compares) : undefined,
    // Shopify omits `available` on some themes' JSON; treat missing as available.
    available: variants.length ? variants.some((v) => v.available !== false) : true,
    image: str(images[0]?.src),
    createdAt: str(p.created_at),
  };
}

export function parseProductsJson(body: unknown): SnapshotProduct[] {
  const list = (body && typeof body === 'object' && Array.isArray((body as Raw).products) ? (body as Raw).products : []) as Raw[];
  return list.map(parseProduct).filter((p): p is SnapshotProduct => p != null);
}

/** Price moves smaller than this (fraction) are rounding noise, not news. */
const MIN_PRICE_MOVE = 0.01;

/**
 * Diff the previous snapshot against the new one. `prev = null` means this
 * is the first check: nothing is "new", it is just the baseline.
 * A product that is on sale and drops price emits sale_started (or a price
 * move) once, never both for the same change.
 */
export function diffSnapshots(prev: SnapshotProduct[] | null, next: SnapshotProduct[]): DiffEvent[] {
  if (!prev) return [];
  const events: DiffEvent[] = [];
  const before = new Map(prev.map((p) => [p.id, p]));
  const after = new Map(next.map((p) => [p.id, p]));
  const base = (p: SnapshotProduct) => ({ productId: p.id, handle: p.handle, title: p.title, image: p.image, productType: p.productType });

  for (const n of next) {
    const o = before.get(n.id);
    if (!o) { events.push({ kind: 'new_product', ...base(n), after: n.minPrice }); continue; }

    const wasOnSale = o.compareAt != null;
    const isOnSale = n.compareAt != null;
    const priceChange = o.minPrice > 0 ? (n.minPrice - o.minPrice) / o.minPrice : 0;
    const moved = Math.abs(priceChange) >= MIN_PRICE_MOVE;

    if (!wasOnSale && isOnSale) {
      events.push({ kind: 'sale_started', ...base(n), before: n.compareAt, after: n.minPrice, change: n.compareAt ? (n.minPrice - n.compareAt) / n.compareAt : undefined });
    } else if (wasOnSale && !isOnSale) {
      events.push({ kind: 'sale_ended', ...base(n), before: o.minPrice, after: n.minPrice, change: moved ? priceChange : undefined });
    } else if (moved) {
      events.push({ kind: priceChange < 0 ? 'price_drop' : 'price_increase', ...base(n), before: o.minPrice, after: n.minPrice, change: priceChange });
    }

    if (o.available && !n.available) events.push({ kind: 'out_of_stock', ...base(n) });
    else if (!o.available && n.available) events.push({ kind: 'back_in_stock', ...base(n) });
  }
  for (const o of prev) if (!after.has(o.id)) events.push({ kind: 'removed', ...base(o), before: o.minPrice });
  return events;
}

export interface CatalogStats {
  products: number;
  avgPrice: number;
  medianPrice: number;
  /** Share of products on sale, 0–1. */
  onSaleShare: number;
  /** Share of products with stock, 0–1. */
  inStockShare: number;
  /** Average discount depth among products on sale, 0–1. */
  avgDiscount: number;
}

export function catalogStats(items: SnapshotProduct[]): CatalogStats {
  if (!items.length) return { products: 0, avgPrice: 0, medianPrice: 0, onSaleShare: 0, inStockShare: 0, avgDiscount: 0 };
  const prices = items.map((p) => p.minPrice).sort((a, b) => a - b);
  const mid = Math.floor(prices.length / 2);
  const median = prices.length % 2 ? prices[mid]! : (prices[mid - 1]! + prices[mid]!) / 2;
  const onSale = items.filter((p) => p.compareAt != null);
  const discounts = onSale.map((p) => (p.compareAt! - p.minPrice) / p.compareAt!);
  return {
    products: items.length,
    avgPrice: prices.reduce((s, v) => s + v, 0) / prices.length,
    medianPrice: median,
    onSaleShare: onSale.length / items.length,
    inStockShare: items.filter((p) => p.available).length / items.length,
    avgDiscount: discounts.length ? discounts.reduce((s, v) => s + v, 0) / discounts.length : 0,
  };
}

/** "https://www.Brand.in/collections/x" → "www.brand.in". Throws on junk. */
export function normaliseDomain(input: string): string {
  const raw = input.trim();
  if (!raw) throw new Error('Enter the store’s web address.');
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw new Error('That does not look like a web address.'); }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) || host === 'localhost') throw new Error('That does not look like a public store address.');
  // Block obvious private targets; this is fetched server-side.
  if (/^(\d+\.){3}\d+$/.test(host)) throw new Error('Use the store’s domain name, not an IP address.');
  return host;
}

/** Meta Ad Library search for a brand name, India, active ads. */
export function adLibraryUrl(name: string): string {
  return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=IN&q=${encodeURIComponent(name)}&search_type=keyword_unordered`;
}
