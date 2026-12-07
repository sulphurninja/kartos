import { dbConnect } from '@/lib/db';
import Store from '@/models/Store';
import { recomputeRfm } from '@/lib/rfm/recompute';

const RFM_DEBOUNCE_MS = 15 * 60 * 1000;

/**
 * Re-score a store's customers. RFM is relative to the whole population, so
 * it is a store-wide job; during webhook bursts we run it at most every 15
 * minutes (the nightly job and `force` catch everything else).
 */
export async function refreshRfm(workspaceId: string, shop: string, force = false): Promise<boolean> {
  await dbConnect();
  const cutoff = new Date(Date.now() - RFM_DEBOUNCE_MS);
  // Claim the slot atomically so concurrent webhooks don't all recompute.
  const claimed = await Store.findOneAndUpdate(
    force ? { shop } : { shop, $or: [{ rfmComputedAt: null }, { rfmComputedAt: { $lt: cutoff } }] },
    { $set: { rfmComputedAt: new Date() } },
  );
  if (!claimed) return false;
  await recomputeRfm(workspaceId, shop);
  return true;
}
