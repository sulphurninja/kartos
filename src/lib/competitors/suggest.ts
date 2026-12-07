import 'server-only';
import mongoose from 'mongoose';
import { z } from 'zod';
import { dbConnect } from '@/lib/db';
import { aiAvailable, generateStructured } from '@/lib/ai/claude';
import { getSettings } from '@/lib/settings';
import Competitor from '@/models/Competitor';
import CompetitorSuggestion, { type SuggestedBrand } from '@/models/CompetitorSuggestion';
import Product from '@/models/Product';
import Store from '@/models/Store';
import { normaliseDomain } from './diff';
import { sampleCatalog } from './storefront';

/**
 * Suggest competitors to track. What we know about the brand (its synced
 * catalogue, the category it gave us, the competitors it already tracks)
 * goes to the AI, which proposes Indian D2C brands. Each proposal is then
 * checked against the live storefront: only domains that serve a Shopify
 * product feed are kept, with their real product count and median price.
 * A brand the AI made up, or one we cannot track, never reaches the merchant.
 */
const DAY = 86_400_000;
export const SUGGEST_EVERY_DAYS = 7;
const KEEP = 8;

const Out = z.object({
  brands: z.array(z.object({
    name: z.string(),
    domain: z.string().describe('The brand’s own store domain, e.g. "mamaearth.in". Not a marketplace.'),
    why: z.string().describe('One sentence: why this brand competes with ours, specific to products and customers.'),
    overlap: z.string().describe('2–4 words naming the overlapping category, e.g. "Vitamin C serums".'),
  })).max(16),
});

const median = (xs: number[]) => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** What we can tell the AI about this brand. Null when we know nothing yet. */
export async function brandProfile(workspaceId: string) {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const [settings, store, types, sample, prices, tracked] = await Promise.all([
    getSettings(workspaceId),
    Store.findOne({ workspaceId: ws, uninstalledAt: { $exists: false } }).select('name shop').lean(),
    Product.aggregate<{ _id: string; n: number }>([
      { $match: { workspaceId: ws, status: { $ne: 'archived' }, productType: { $nin: [null, ''] } } },
      { $group: { _id: '$productType', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 8 },
    ]),
    Product.find({ workspaceId: ws, status: { $ne: 'archived' } }).select('title').sort({ updatedAtShopify: -1 }).limit(25).lean(),
    Product.find({ workspaceId: ws, status: { $ne: 'archived' }, price: { $gt: 0 } }).select('price').limit(500).lean(),
    Competitor.find({ workspaceId: ws }).select('name domain').lean(),
  ]);
  const lines: string[] = [];
  const name = settings.brand?.name || store?.name;
  if (name) lines.push(`Our brand: ${name}${store?.shop ? ` (${store.shop})` : ''}.`);
  if (settings.brand?.category) lines.push(`What we sell: ${settings.brand.category}.`);
  if (types.length) lines.push(`Our product types: ${types.map((t) => `${t._id} (${t.n})`).join(', ')}.`);
  if (sample.length) lines.push(`Some of our products: ${sample.map((p) => p.title).join('; ')}.`);
  const med = median(prices.map((p) => p.price));
  if (med) lines.push(`Our median price: ₹${Math.round(med)}.`);
  if (settings.brand?.audience) lines.push(`Our audience: ${settings.brand.audience}.`);
  if (settings.brand?.usp) lines.push(`What makes us different: ${settings.brand.usp}.`);
  if (tracked.length) lines.push(`Competitors we already track (do not repeat; suggest more like them): ${tracked.map((c) => `${c.name} (${c.domain})`).join(', ')}.`);
  // A brand name alone is not enough to find real competitors.
  const enough = !!(settings.brand?.category || types.length || sample.length || tracked.length);
  return enough ? { lines, ownDomains: store?.shop ? [store.shop] : [], tracked: tracked.map((c) => c.domain) } : null;
}

async function verify(domain: string): Promise<{ products: number; medianPrice?: number } | null> {
  try {
    const products = await sampleCatalog(domain);
    if (!products.length) return null;
    return { products: products.length, medianPrice: median(products.map((p) => p.minPrice).filter((x) => x > 0)) };
  } catch {
    return null;
  }
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]!); }
  }));
  return out;
}

/** Run a suggestion pass now. Saves and returns the result; never throws for the AI or a store being down. */
export async function suggestCompetitors(workspaceId: string): Promise<{ ok: boolean; error?: string; count: number }> {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const profile = await brandProfile(workspaceId);
  if (!profile) return { ok: false, error: 'Tell us what you sell first.', count: 0 };
  if (!(await aiAvailable(workspaceId))) return { ok: false, error: 'AI is not set up.', count: 0 };

  const prev = await CompetitorSuggestion.findOneAndUpdate(
    { workspaceId: ws },
    { $set: { status: 'running', startedAt: new Date(), error: undefined }, $setOnInsert: { items: [], dismissed: [] } },
    { upsert: true, new: false },
  ).lean();
  const skip = new Set([...profile.tracked, ...profile.ownDomains, ...(prev?.dismissed ?? [])].map((d) => d.replace(/^www\./, '')));

  try {
    const out = await generateStructured(workspaceId, {
      system: `You know the Indian D2C (direct-to-consumer) market well. Given a brand, list the Indian D2C brands it most directly competes with for the same shoppers: same categories, similar price band, selling on their own website.
Prefer brands that run their own Shopify store and advertise on Meta. Give each brand's real primary store domain. Never list marketplaces (Amazon, Flipkart, Nykaa, Myntra, Meesho), retailers or the brand itself. If unsure of a domain, leave the brand out.`,
      prompt: `${profile.lines.join('\n')}\n\nList up to 14 direct competitors, closest first.`,
      schema: Out,
      effort: 'medium',
      maxTokens: 3000,
    });

    const seen = new Set<string>();
    const candidates = out.brands.flatMap((b) => {
      let domain: string;
      try { domain = normaliseDomain(b.domain).replace(/^www\./, ''); } catch { return []; }
      if (skip.has(domain) || seen.has(domain)) return [];
      seen.add(domain);
      return [{ ...b, domain }];
    });
    const checked = await mapLimit(candidates, 5, async (c) => {
      // Many stores only answer on www.
      const v = (await verify(c.domain)) ?? (await verify(`www.${c.domain}`));
      return v ? ({ name: c.name.trim(), domain: c.domain, why: c.why.trim(), overlap: c.overlap.trim(), ...v } satisfies SuggestedBrand) : null;
    });
    const items = (checked.filter((x) => x !== null) as SuggestedBrand[]).slice(0, KEEP);
    await CompetitorSuggestion.updateOne({ workspaceId: ws }, {
      $set: { status: 'ready', items, basis: profile.lines.slice(0, 3).join(' '), finishedAt: new Date() },
    });
    return { ok: true, count: items.length };
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : String(err);
    await CompetitorSuggestion.updateOne({ workspaceId: ws }, { $set: { status: prev?.items?.length ? 'ready' : 'failed', error: message, finishedAt: new Date() } });
    return { ok: false, error: message, count: 0 };
  }
}

/** True when a workspace has no suggestions yet, or they are a week old (and none is running). */
export function suggestionsDue(s: { status?: string; finishedAt?: Date; startedAt?: Date } | null): boolean {
  if (!s) return true;
  if (s.status === 'running') return !!s.startedAt && Date.now() - new Date(s.startedAt).getTime() > 15 * 60_000; // stuck run
  return !s.finishedAt || Date.now() - new Date(s.finishedAt).getTime() > SUGGEST_EVERY_DAYS * DAY;
}

/** Cron: refresh suggestions for workspaces with a connected store, weekly. */
export async function refreshDueSuggestions(): Promise<string> {
  await dbConnect();
  const workspaces = await Store.distinct('workspaceId', { uninstalledAt: { $exists: false } });
  let done = 0;
  for (const ws of workspaces.slice(0, 50)) {
    const s = await CompetitorSuggestion.findOne({ workspaceId: ws }).select('status startedAt finishedAt').lean();
    if (!suggestionsDue(s)) continue;
    const r = await suggestCompetitors(String(ws));
    if (r.ok) done++;
    if (done >= 5) break;
  }
  return `${done} workspace${done === 1 ? '' : 's'} refreshed`;
}
