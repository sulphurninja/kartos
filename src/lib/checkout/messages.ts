import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Checkout, { type Channel } from '@/models/Checkout';
import AutomationRun from '@/models/AutomationRun';
import MessageLog from '@/models/MessageLog';

/**
 * Recovery messages for checkouts. Journeys (Engage) start one
 * AutomationRun per abandoned checkout with `subject.checkoutId`, and every
 * message they send is logged in MessageLog with `source.runId`. That join
 * is the source of truth for "did we message this shopper". Engage may also
 * call recordRecoveryAttempt() to note attempts on the checkout itself.
 */

export const DELIVERED_STATUSES = ['sent', 'delivered', 'read', 'replied'] as const;
const oid = (id: string | mongoose.Types.ObjectId) => new mongoose.Types.ObjectId(String(id));

/** Run ids per checkout, for a set of checkouts. */
export async function runsByCheckout(workspaceId: string, checkoutIds: Array<string | mongoose.Types.ObjectId>): Promise<Map<string, mongoose.Types.ObjectId[]>> {
  const out = new Map<string, mongoose.Types.ObjectId[]>();
  if (!checkoutIds.length) return out;
  await dbConnect();
  const runs = await AutomationRun.find({ workspaceId: oid(workspaceId), 'subject.checkoutId': { $in: checkoutIds.map(oid) } })
    .select('_id subject.checkoutId').lean();
  for (const r of runs) {
    const k = String(r.subject?.checkoutId);
    out.set(k, [...(out.get(k) ?? []), r._id as mongoose.Types.ObjectId]);
  }
  return out;
}

/**
 * Which of these checkouts got at least one recovery message out the door,
 * and which of those were read. Bounded by the size of `checkoutIds`.
 */
export async function messagedCheckouts(workspaceId: string, checkoutIds: Array<string | mongoose.Types.ObjectId>): Promise<{ messaged: Set<string>; read: Set<string> }> {
  const messaged = new Set<string>();
  const read = new Set<string>();
  const runs = await runsByCheckout(workspaceId, checkoutIds);
  if (!runs.size) return { messaged, read };
  const runToCheckout = new Map<string, string>();
  for (const [c, ids] of runs) for (const r of ids) runToCheckout.set(String(r), c);
  const logs = await MessageLog.aggregate<{ _id: mongoose.Types.ObjectId; read: boolean }>([
    { $match: { workspaceId: oid(workspaceId), 'source.runId': { $in: [...runToCheckout.keys()].map(oid) }, status: { $in: [...DELIVERED_STATUSES] } } },
    { $group: { _id: '$source.runId', read: { $max: { $in: ['$status', ['read', 'replied']] } } } },
  ]);
  for (const l of logs) {
    const c = runToCheckout.get(String(l._id));
    if (!c) continue;
    messaged.add(c);
    if (l.read) read.add(c);
  }
  return { messaged, read };
}

/** Messages sent for one checkout, oldest first (detail view and attribution). */
export async function checkoutMessages(workspaceId: string, checkoutId: string) {
  const runs = (await runsByCheckout(workspaceId, [checkoutId])).get(checkoutId) ?? [];
  if (!runs.length) return [];
  return MessageLog.find({ workspaceId: oid(workspaceId), 'source.runId': { $in: runs } })
    .sort({ sentAt: 1 }).limit(50)
    .select('channel template status error sentAt').lean();
}

/** Optional hook for journeys: note a recovery attempt on the checkout itself. */
export async function recordRecoveryAttempt(
  workspaceId: string,
  checkoutId: string,
  attempt: { step: number; channel: Channel; incentive?: number; status?: 'sent' | 'failed' | 'clicked' },
): Promise<void> {
  if (!mongoose.isValidObjectId(checkoutId)) return;
  await dbConnect();
  await Checkout.updateOne(
    { _id: oid(checkoutId), workspaceId: oid(workspaceId) },
    { $push: { recovery: { $each: [{ step: attempt.step, channel: attempt.channel, sentAt: new Date(), incentive: attempt.incentive, status: attempt.status ?? 'sent' }], $slice: -20 } } },
  );
}
