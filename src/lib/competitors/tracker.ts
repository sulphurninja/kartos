import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Competitor from '@/models/Competitor';
import CompetitorEvent from '@/models/CompetitorEvent';
import { catalogStats, diffSnapshots } from './diff';
import { fetchCatalog } from './storefront';

/**
 * Competitor tracking (job every 6 h, plus "Check now"). Snapshot each
 * store's public catalogue, diff it against the previous snapshot, write
 * CompetitorEvents and refresh stats. Failures back off exponentially
 * (6 h, 12 h, 24 h, capped at 48 h) so a blocked store isn't hammered.
 */
const INTERVAL_MS = 6 * 3_600_000;
/** Next check slightly under 6 h, so the 6-hourly job always finds it due. */
const NEXT_MS = INTERVAL_MS - 20 * 60_000;
const MAX_PER_TICK = 25;

export interface CheckResult { products: number; events: number; truncated: boolean }

export async function checkCompetitor(id: string | mongoose.Types.ObjectId): Promise<CheckResult> {
  await dbConnect();
  const c = await Competitor.findById(id);
  if (!c) throw new Error('Competitor not found');
  const now = new Date();
  try {
    const { products, truncated } = await fetchCatalog(c.domain);
    const firstCheck = !c.lastSuccessAt;
    // A store that suddenly returns nothing is more likely blocking us than empty.
    if (!products.length && c.products.length > 0) throw new Error('The store returned an empty catalogue; keeping the last snapshot.');
    const prev = firstCheck ? null : (c.toObject().products as typeof products);
    // When the catalogue was cut at the page cap, products past it are not "removed".
    const events = diffSnapshots(prev, products).filter((e) => !(truncated && e.kind === 'removed'));
    if (events.length) {
      await CompetitorEvent.insertMany(events.map((e) => ({ ...e, workspaceId: c.workspaceId, competitorId: c._id, at: now })), { ordered: false });
    }
    c.products = products;
    c.stats = catalogStats(products);
    c.platform = 'shopify';
    c.status = 'ok';
    c.truncated = truncated;
    c.lastCheckedAt = now;
    c.lastSuccessAt = now;
    c.lastError = undefined;
    c.failures = 0;
    c.nextCheckAt = new Date(now.getTime() + NEXT_MS);
    await c.save();
    return { products: products.length, events: events.length, truncated };
  } catch (err) {
    const failures = (c.failures ?? 0) + 1;
    await Competitor.updateOne({ _id: c._id }, {
      $set: {
        status: 'error',
        lastError: err instanceof Error ? err.message : String(err),
        lastCheckedAt: now,
        failures,
        nextCheckAt: new Date(now.getTime() + Math.min(NEXT_MS * 2 ** (failures - 1), 48 * 3_600_000)),
      },
    });
    throw err;
  }
}

export async function checkAllCompetitors(): Promise<string | void> {
  await dbConnect();
  const due = await Competitor.find({ $or: [{ nextCheckAt: { $lte: new Date() } }, { nextCheckAt: { $exists: false } }] })
    .sort({ nextCheckAt: 1 }).limit(MAX_PER_TICK).select('_id').lean();
  if (!due.length) return 'nothing due';
  let ok = 0; let failed = 0; let events = 0;
  for (const d of due) {
    try { const r = await checkCompetitor(d._id); ok++; events += r.events; } catch { failed++; }
  }
  return `${ok} checked, ${failed} failed, ${events} events`;
}
