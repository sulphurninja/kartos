import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Customer from '@/models/Customer';
import { computeRfm, daysBetween, type RfmInput } from './rfm';

/**
 * Re-score every customer of a workspace (optionally one store) and persist
 * the result. Scores are relative to the whole population, so a single new
 * order can move other customers' quintiles; run this after order syncs and
 * nightly. Only customers with at least one order are scored.
 */
export async function recomputeRfm(workspaceId: string, shop?: string, now = new Date()): Promise<number> {
  await dbConnect();
  const filter = {
    workspaceId: new mongoose.Types.ObjectId(workspaceId),
    ...(shop ? { shop } : {}),
    'stats.ordersCount': { $gte: 1 },
    'stats.lastOrderAt': { $exists: true },
  };

  const rows = await Customer.find(filter)
    .select('customerKey stats.ordersCount stats.totalSpent stats.lastOrderAt')
    .lean<Array<{ _id: mongoose.Types.ObjectId; stats: { ordersCount: number; totalSpent: number; lastOrderAt: Date } }>>();

  const inputs: RfmInput[] = rows.map((c) => ({
    key: String(c._id),
    recencyDays: daysBetween(new Date(c.stats.lastOrderAt), now),
    frequency: c.stats.ordersCount,
    monetary: c.stats.totalSpent,
  }));

  const scores = computeRfm(inputs);
  if (scores.size === 0) return 0;

  const ops = [...scores.entries()].map(([id, s]) => ({
    updateOne: {
      filter: { _id: new mongoose.Types.ObjectId(id) },
      update: {
        $set: {
          rfm: { r: s.r, f: s.f, m: s.m, tier: s.tier, recencyDays: s.recencyDays, computedAt: now },
        },
      },
    },
  }));

  // Chunked so a 500k-customer store does not build one giant request.
  const CHUNK = 1000;
  for (let i = 0; i < ops.length; i += CHUNK) {
    await Customer.bulkWrite(ops.slice(i, i + CHUNK), { ordered: false });
  }
  return ops.length;
}
