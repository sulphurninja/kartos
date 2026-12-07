import 'server-only';
import { parseProductsJson, type SnapshotProduct } from './diff';

/**
 * Polite reader for public Shopify storefronts. Identifies itself, times
 * out, backs off on 429/5xx (honouring Retry-After), pauses between pages
 * and stops at 20 pages (5,000 products).
 */
export const USER_AGENT = 'KartosBot/1.0 (+https://kartos.ai/bot)';
const PAGE_SIZE = 250;
const MAX_PAGES = 20;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class StorefrontError extends Error {
  constructor(message: string, public status?: number) { super(message); }
}

async function getJson(url: string, attempt = 0): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      cache: 'no-store',
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    if (attempt < 2) { await sleep(2000 * 2 ** attempt); return getJson(url, attempt + 1); }
    throw new StorefrontError(`Could not reach the store (${err instanceof Error ? err.message : 'network error'}).`);
  }
  if (res.status === 429 || res.status >= 500) {
    if (attempt < 3) {
      const retryAfter = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 30) * 1000 : 2000 * 2 ** attempt);
      return getJson(url, attempt + 1);
    }
    throw new StorefrontError(res.status === 429 ? 'The store is rate-limiting us. We will try again later.' : `The store returned ${res.status}.`, res.status);
  }
  if (res.status === 404) throw new StorefrontError('This store does not publish /products.json, so it is probably not a Shopify store (or it is password-protected).', 404);
  if (res.status === 401 || res.status === 403) throw new StorefrontError('The store blocked catalogue access (password page or bot protection).', res.status);
  if (!res.ok) throw new StorefrontError(`The store returned ${res.status}.`, res.status);
  const type = res.headers.get('content-type') ?? '';
  const text = await res.text();
  if (!type.includes('json') && !text.trimStart().startsWith('{')) throw new StorefrontError('The store did not return a product feed. It may not be on Shopify.');
  try { return JSON.parse(text); } catch { throw new StorefrontError('The store’s product feed could not be read.'); }
}

/** Validate a domain is a Shopify storefront; returns the shop name if it has one. */
export async function probeStore(domain: string): Promise<{ sample: number }> {
  const body = await getJson(`https://${domain}/products.json?limit=1`);
  if (!body || typeof body !== 'object' || !Array.isArray((body as { products?: unknown }).products)) {
    throw new StorefrontError('The store did not return a Shopify product feed.');
  }
  return { sample: parseProductsJson(body).length };
}

/** First page of a storefront's catalogue (one request), to size up a brand before tracking it. */
export async function sampleCatalog(domain: string): Promise<SnapshotProduct[]> {
  return parseProductsJson(await getJson(`https://${domain}/products.json?limit=${PAGE_SIZE}`));
}

/** Full catalogue snapshot (up to 5,000 products). */
export async function fetchCatalog(domain: string): Promise<{ products: SnapshotProduct[]; truncated: boolean }> {
  const seen = new Map<string, SnapshotProduct>();
  let truncated = false;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const body = await getJson(`https://${domain}/products.json?limit=${PAGE_SIZE}&page=${page}`);
    const raw = (body as { products?: unknown[] }).products;
    const items = parseProductsJson(body);
    for (const p of items) seen.set(p.id, p);
    if (!Array.isArray(raw) || raw.length < PAGE_SIZE) break;
    if (page === MAX_PAGES) truncated = true;
    await sleep(500);
  }
  return { products: [...seen.values()], truncated };
}
