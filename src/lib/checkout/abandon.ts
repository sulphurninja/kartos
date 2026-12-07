import 'server-only';
import { dbConnect } from '@/lib/db';
import Checkout from '@/models/Checkout';
import { getSettings } from '@/lib/settings';
import { emit } from '@/lib/events';

const MIN = 60_000;
const DAY = 86_400_000;
/** Max checkouts marked abandoned per tick, across all workspaces. */
const BATCH = 300;
/** Carts that went quiet longer ago than this are marked but not nudged (e.g. after downtime). */
const NUDGE_WINDOW_MS = DAY;
export const EXPIRE_AFTER_DAYS = 7;

/**
 * Cron (every minute). Open checkouts whose shopper can be reached and that
 * have been quiet longer than the workspace's first-nudge delay become
 * 'abandoned' and emit checkout_abandoned, which starts recovery journeys.
 * Each row is claimed with a conditional update, so overlapping ticks never
 * emit twice. Sessions quiet for 7 days expire.
 */
export async function markAbandonedCheckouts(): Promise<string> {
  await dbConnect();
  const now = Date.now();

  const expired = await Checkout.updateMany(
    { status: { $in: ['open', 'abandoned'] }, lastActivityAt: { $lt: new Date(now - EXPIRE_AFTER_DAYS * DAY) } },
    { $set: { status: 'expired', expiredAt: new Date(now) } },
  );

  // Cheapest possible pre-filter (1 minute), then each workspace's own delay.
  const reachable = { $or: [{ phone: { $exists: true, $nin: [null, ''] } }, { email: { $exists: true, $nin: [null, ''] } }] };
  const workspaceIds = await Checkout.distinct('workspaceId', {
    status: 'open', completedAt: { $exists: false }, lastActivityAt: { $lt: new Date(now - MIN) }, ...reachable,
  });

  let marked = 0;
  let emitted = 0;
  for (const wsId of workspaceIds) {
    if (marked >= BATCH) break;
    const workspaceId = String(wsId);
    const settings = await getSettings(workspaceId);
    const delay = Math.max(1, Number(settings.recovery.firstNudgeMinutes) || 30) * MIN;

    const candidates = await Checkout.find({
      workspaceId: wsId, status: 'open', completedAt: { $exists: false }, lastActivityAt: { $lt: new Date(now - delay) }, ...reachable,
    }).sort({ lastActivityAt: 1 }).limit(BATCH - marked).select('_id lastActivityAt').lean();

    for (const c of candidates) {
      const fresh = now - c.lastActivityAt.getTime() <= NUDGE_WINDOW_MS + delay;
      const claimed = await Checkout.findOneAndUpdate(
        { _id: c._id, status: 'open' },
        { $set: { status: 'abandoned', abandonedAt: new Date(now), ...(fresh ? { abandonEventAt: new Date(now) } : {}) } },
        { new: true },
      ).lean();
      if (!claimed) continue;
      marked++;
      if (!fresh) continue;
      await emit({
        type: 'checkout_abandoned',
        workspaceId,
        checkoutId: String(claimed._id),
        customerKey: claimed.customerKey,
        phone: claimed.phone,
        email: claimed.email,
        name: claimed.name,
        value: claimed.total,
        recoveryUrl: claimed.recoveryUrl,
        source: claimed.source ?? 'shopify',
        risk: claimed.providerRisk,
      });
      emitted++;
    }
  }
  return `${marked} abandoned, ${emitted} nudged, ${expired.modifiedCount} expired`;
}
