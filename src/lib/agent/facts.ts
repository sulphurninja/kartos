import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import Automation from '@/models/Automation';
import Checkout from '@/models/Checkout';
import Competitor from '@/models/Competitor';
import CompetitorEvent from '@/models/CompetitorEvent';
import Customer from '@/models/Customer';
import MoveDecision from '@/models/MoveDecision';
import Order from '@/models/Order';
import Product from '@/models/Product';
import Segment from '@/models/Segment';
import { buildMoves, MIN_PINCODE_COD_ORDERS, RISKY_PINCODE_RTO_RATE, type Move, type MoveFacts, type PresetKey } from './moves';

const DAY = 86_400_000;

/** Words that carry meaning in a product title, for loose matching. */
export function titleWords(t: string): Set<string> {
  const stop = new Set(['the', 'and', 'for', 'with', 'pack', 'of', 'ml', 'gm', 'g', 'kg', 'new', 'combo', 'set']);
  return new Set(t.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !stop.has(w)));
}

/** Read everything the move rules need. Each query is bounded and indexed. */
export async function gatherFacts(workspaceId: string, now = new Date()): Promise<MoveFacts> {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const d30 = new Date(now.getTime() - 30 * DAY);
  const d90 = new Date(now.getTime() - 90 * DAY);
  const d7 = new Date(now.getTime() - 7 * DAY);
  const settings = await getSettings(workspaceId);
  const blocked = new Set(settings.cod.blockedPincodes ?? []);

  const [tierRows, automations, abandoned, orders30, codRto, pincodes, avgSpend, segments, drops] = await Promise.all([
    Customer.aggregate<{ _id: string; customers: number; revenue: number }>([
      { $match: { workspaceId: ws, 'rfm.tier': { $exists: true } } },
      { $group: { _id: '$rfm.tier', customers: { $sum: 1 }, revenue: { $sum: '$stats.totalSpent' } } },
    ]),
    Automation.find({ workspaceId: ws, preset: { $exists: true, $ne: null } }).select('preset status').lean(),
    Checkout.aggregate<{ count: number; value: number }>([
      { $match: { workspaceId: ws, status: 'abandoned', abandonedAt: { $gte: d30 } } },
      { $group: { _id: null, count: { $sum: 1 }, value: { $sum: '$total' } } },
    ]),
    Order.aggregate<{ orders: number; cod: number; revenue: number }>([
      { $match: { workspaceId: ws, placedAt: { $gte: d30 }, cancelledAt: null } },
      { $group: { _id: null, orders: { $sum: 1 }, cod: { $sum: { $cond: [{ $eq: ['$paymentMethod', 'cod'] }, 1, 0] } }, revenue: { $sum: { $subtract: ['$total', { $ifNull: ['$refundedTotal', 0] }] } } } },
    ]),
    Order.aggregate<{ cod: number; rto: number }>([
      { $match: { workspaceId: ws, placedAt: { $gte: d90 }, paymentMethod: 'cod' } },
      { $group: { _id: null, cod: { $sum: 1 }, rto: { $sum: { $cond: ['$rto', 1, 0] } } } },
    ]),
    Order.aggregate<{ _id: string; cod: number; rto: number }>([
      { $match: { workspaceId: ws, placedAt: { $gte: d90 }, paymentMethod: 'cod', 'shipping.pincode': { $nin: [null, ''] } } },
      { $group: { _id: '$shipping.pincode', cod: { $sum: 1 }, rto: { $sum: { $cond: ['$rto', 1, 0] } } } },
      { $match: { cod: { $gte: MIN_PINCODE_COD_ORDERS } } },
      { $match: { $expr: { $gte: [{ $divide: ['$rto', '$cod'] }, RISKY_PINCODE_RTO_RATE] } } },
      { $sort: { rto: -1 } },
      { $limit: 200 },
    ]),
    Customer.aggregate<{ avg: number }>([
      { $match: { workspaceId: ws, 'stats.ordersCount': { $gte: 1 } } },
      { $group: { _id: null, avg: { $avg: '$stats.totalSpent' } } },
    ]),
    Segment.find({ workspaceId: ws }).select('name').lean(),
    CompetitorEvent.find({ workspaceId: ws, kind: 'price_drop', at: { $gte: d7 } }).sort({ at: -1 }).limit(20).lean(),
  ]);

  const threshold = Math.max(1000, Math.round(((avgSpend[0]?.avg ?? 0) * 2) / 100) * 100);
  const slipping = await Customer.aggregate<{ count: number; spent: number }>([
    { $match: { workspaceId: ws, 'rfm.tier': { $in: ['at_risk', 'cant_lose'] }, 'stats.totalSpent': { $gte: threshold } } },
    { $group: { _id: null, count: { $sum: 1 }, spent: { $sum: '$stats.totalSpent' } } },
  ]);

  // Match competitor drops to our catalogue by shared title words.
  const competitorDrops: MoveFacts['competitorDrops'] = [];
  if (drops.length) {
    const [products, competitors] = await Promise.all([
      Product.find({ workspaceId: ws }).select('title price').limit(500).lean(),
      Competitor.find({ workspaceId: ws, _id: { $in: drops.map((d) => d.competitorId) } }).select('name').lean(),
    ]);
    const names = new Map(competitors.map((c) => [String(c._id), c.name]));
    const catalogue = products.map((p) => ({ p, words: titleWords(p.title) }));
    for (const d of drops) {
      const words = titleWords(d.title);
      let best: { title: string; price: number; score: number } | null = null;
      for (const { p, words: pw } of catalogue) {
        let shared = 0;
        for (const w of words) if (pw.has(w)) shared++;
        const score = shared / Math.max(1, Math.min(words.size, pw.size));
        if (shared >= 2 && score >= 0.5 && (!best || score > best.score)) best = { title: p.title, price: p.price, score };
      }
      if (best) competitorDrops.push({ id: String(d._id), competitor: names.get(String(d.competitorId)) ?? 'A competitor', title: d.title, before: d.before, after: d.after, ourProduct: best.title, ourPrice: best.price });
    }
  }

  const presets: MoveFacts['presets'] = {};
  for (const a of automations) {
    const k = a.preset as PresetKey;
    // An active copy wins over drafts.
    if (presets[k] !== 'active') presets[k] = a.status;
  }

  const o = orders30[0];
  return {
    tiers: Object.fromEntries(tierRows.map((r) => [r._id, { customers: r.customers, revenue: r.revenue }])),
    presets,
    abandoned30d: { count: abandoned[0]?.count ?? 0, value: abandoned[0]?.value ?? 0 },
    orders30d: { orders: o?.orders ?? 0, codOrders: o?.cod ?? 0, aov: o?.orders ? o.revenue / o.orders : 0 },
    codRto90d: { codOrders: codRto[0]?.cod ?? 0, rto: codRto[0]?.rto ?? 0 },
    rtoCost: settings.cod.rtoCost,
    riskyPincodes: pincodes.filter((p) => !blocked.has(p._id)).map((p) => ({ pincode: p._id, codOrders: p.cod, rto: p.rto })),
    slippingHighSpenders: { count: slipping[0]?.count ?? 0, spent: slipping[0]?.spent ?? 0, threshold },
    segmentNames: segments.map((s) => s.name),
    competitorDrops,
    fatiguedAds: await fatiguedAds(ws, now),
  };
}

/**
 * Ads whose CTR in the last 7 days fell by 30%+ against the 7 days before.
 * Ad insight data belongs to the Ads module; read its collection only if it
 * exists, and tolerate any shape we don't recognise.
 */
async function fatiguedAds(ws: mongoose.Types.ObjectId, now: Date): Promise<MoveFacts['fatiguedAds']> {
  try {
    const db = mongoose.connection.db;
    if (!db) return [];
    const exists = await db.listCollections({ name: 'adinsights' }, { nameOnly: true }).hasNext();
    if (!exists) return [];
    const d7 = new Date(now.getTime() - 7 * DAY);
    const d14 = new Date(now.getTime() - 14 * DAY);
    const rows = await db.collection('adinsights').aggregate<{ _id: string; name?: string; impNow: number; clkNow: number; impBefore: number; clkBefore: number; spend: number }>([
      { $match: { workspaceId: ws, date: { $gte: d14 }, adId: { $exists: true } } },
      {
        $group: {
          _id: '$adId',
          name: { $last: '$adName' },
          impNow: { $sum: { $cond: [{ $gte: ['$date', d7] }, { $ifNull: ['$impressions', 0] }, 0] } },
          clkNow: { $sum: { $cond: [{ $gte: ['$date', d7] }, { $ifNull: ['$clicks', 0] }, 0] } },
          impBefore: { $sum: { $cond: [{ $lt: ['$date', d7] }, { $ifNull: ['$impressions', 0] }, 0] } },
          clkBefore: { $sum: { $cond: [{ $lt: ['$date', d7] }, { $ifNull: ['$clicks', 0] }, 0] } },
          spend: { $sum: { $cond: [{ $gte: ['$date', d7] }, { $ifNull: ['$spend', 0] }, 0] } },
        },
      },
      { $match: { impNow: { $gte: 2000 }, impBefore: { $gte: 2000 } } },
      { $limit: 500 },
    ]).toArray();
    return rows
      .map((r) => ({ id: String(r._id), name: r.name ?? `Ad ${r._id}`, ctrNow: r.clkNow / r.impNow, ctrBefore: r.clkBefore / r.impBefore, spend: r.spend }))
      .filter((a) => a.ctrBefore > 0 && a.ctrNow <= a.ctrBefore * 0.7)
      .sort((a, b) => b.spend - a.spend)
      .slice(0, 5);
  } catch {
    return [];
  }
}

export interface MoveWithState extends Move { decision?: 'approved' | 'dismissed' }

/**
 * Open moves for a workspace: derived fresh, minus those already approved
 * or dismissed (dismissals come back after their snooze if still relevant).
 */
export async function listMoves(workspaceId: string, now = new Date()): Promise<Move[]> {
  const [facts, decisions] = await Promise.all([
    gatherFacts(workspaceId, now),
    MoveDecision.find({ workspaceId: new mongoose.Types.ObjectId(workspaceId) }).select('moveId decision snoozeUntil').lean(),
  ]);
  const closed = new Set(
    decisions.filter((d) => d.decision === 'approved' || !d.snoozeUntil || d.snoozeUntil > now).map((d) => d.moveId),
  );
  return buildMoves(facts).filter((m) => !closed.has(m.id));
}
