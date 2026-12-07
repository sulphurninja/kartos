import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Store from '@/models/Store';
import TrackedEvent from '@/models/TrackedEvent';
import { mapEvent, type PixelEvent } from './pixel';

/**
 * Pixel ingestion. The public pixel key is the Store's `pixelToken`
 * (generated at install). Lookups are cached per instance for 5 minutes,
 * including misses, so junk keys don't hit Mongo on every request.
 */
type Resolved = { workspaceId: mongoose.Types.ObjectId; shop: string } | null;
const cache = new Map<string, { at: number; v: Resolved }>();
const TTL = 5 * 60_000;

export async function resolvePixelKey(key: string): Promise<Resolved> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.v;
  await dbConnect();
  const s = await Store.findOne({ pixelToken: key, uninstalledAt: { $exists: false } }).select('workspaceId shop').lean();
  const v: Resolved = s ? { workspaceId: s.workspaceId, shop: s.shop } : null;
  if (cache.size > 5000) cache.clear();
  cache.set(key, { at: Date.now(), v });
  return v;
}

export async function ingestBatch(store: NonNullable<Resolved>, events: PixelEvent[]) {
  await dbConnect();
  const now = new Date();
  const docs = events.map((e) => ({ workspaceId: store.workspaceId, ...mapEvent(e, store.shop, now) }));
  try {
    await TrackedEvent.insertMany(docs, { ordered: false });
  } catch (err) {
    // Duplicate eventIds (retried beacons) are expected; anything else is real.
    const writeErrors = (err as { writeErrors?: Array<{ code?: number; err?: { code?: number } }> }).writeErrors;
    const onlyDupes = Array.isArray(writeErrors) && writeErrors.every((w) => (w.code ?? w.err?.code) === 11000);
    if (!onlyDupes && (err as { code?: number }).code !== 11000) throw err;
  }

  // Identity: once a browser gives contact details at checkout, attach the
  // customer key to its earlier anonymous events.
  const identified = new Map<string, string>();
  for (const d of docs) if (d.customerKey) identified.set(d.anonId, d.customerKey);
  for (const [anonId, customerKey] of identified) {
    await TrackedEvent.updateMany(
      { workspaceId: store.workspaceId, shop: store.shop, anonId, customerKey: { $exists: false } },
      { $set: { customerKey } },
    );
  }
  return docs.length;
}
