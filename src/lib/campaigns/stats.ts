import 'server-only';
import mongoose from 'mongoose';
import MessageLog from '@/models/MessageLog';

export interface DeliveryStats { logged: number; sent: number; delivered: number; read: number; replied: number; failed: number; skipped: number }

const EMPTY: DeliveryStats = { logged: 0, sent: 0, delivered: 0, read: 0, replied: 0, failed: 0, skipped: 0 };

/** Turn status counts into a cumulative funnel: read implies delivered implies sent. */
export function funnelFrom(counts: Record<string, number>): DeliveryStats {
  const g = (k: string) => counts[k] ?? 0;
  const replied = g('replied');
  const read = g('read') + replied;
  const delivered = g('delivered') + read;
  return {
    logged: Object.values(counts).reduce((a, b) => a + b, 0),
    sent: g('sent') + delivered,
    delivered, read, replied,
    failed: g('failed'),
    skipped: g('skipped'),
  };
}

/** Delivery funnel per campaign, from MessageLog (kept current by Zaptick status webhooks). */
export async function campaignDelivery(workspaceId: mongoose.Types.ObjectId, ids: mongoose.Types.ObjectId[]): Promise<Map<string, DeliveryStats>> {
  if (!ids.length) return new Map();
  const rows = await MessageLog.aggregate<{ _id: { c: mongoose.Types.ObjectId; s: string }; n: number }>([
    { $match: { workspaceId, 'source.kind': 'campaign', 'source.id': { $in: ids } } },
    { $group: { _id: { c: '$source.id', s: '$status' }, n: { $sum: 1 } } },
  ]);
  const by = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const k = String(r._id.c);
    by.set(k, { ...(by.get(k) ?? {}), [r._id.s]: r.n });
  }
  return new Map(ids.map((id) => [String(id), by.has(String(id)) ? funnelFrom(by.get(String(id))!) : { ...EMPTY }]));
}
