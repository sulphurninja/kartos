import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import TrackedEvent, { type EventType } from '@/models/TrackedEvent';
import Order from '@/models/Order';

/** Everything the Visitors page reads, from Mongo only. */
export interface VisitorsReport {
  days: number;
  totalEvents: number;
  activeNow: number;
  funnel: { sessions: number; productViews: number; addToCart: number; checkout: number; orders: number };
  shopifyOrders: number;
  products: Array<{ id: string; title: string; views: number; carts: number }>;
  sources: Array<{ source: string; sessions: number }>;
  campaigns: Array<{ source: string; campaign: string; sessions: number }>;
  devices: { mobile: number; desktop: number; tablet: number; unknown: number };
  visitors: number;
  identified: number;
  recent: Array<{ id: string; type: EventType; path?: string; title?: string; query?: string; total?: number; device?: string; source?: string; identified: boolean; ts: string }>;
}

export async function hasAnyEvents(workspaceId: string): Promise<boolean> {
  await dbConnect();
  return !!(await TrackedEvent.exists({ workspaceId: new mongoose.Types.ObjectId(workspaceId) }));
}

export async function loadVisitors(workspaceId: string, days: number): Promise<VisitorsReport> {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const since = new Date(Date.now() - days * 86_400_000);
  const match = { workspaceId: ws, ts: { $gte: since } };

  const [totalEvents, active, funnelAgg, productAgg, sessionAgg, campaignAgg, visitorAgg, recent, shopifyOrders] = await Promise.all([
    TrackedEvent.countDocuments(match),
    TrackedEvent.distinct('anonId', { workspaceId: ws, ts: { $gte: new Date(Date.now() - 30 * 60_000) } }),
    TrackedEvent.aggregate<{ _id: string; n: number }>([
      { $match: match },
      { $group: { _id: { t: '$type', s: '$sessionId' } } },
      { $group: { _id: '$_id.t', n: { $sum: 1 } } },
    ]),
    TrackedEvent.aggregate<{ _id: string; title?: string; views: number; carts: number }>([
      { $match: { ...match, type: { $in: ['product_view', 'add_to_cart'] }, 'props.productId': { $exists: true } } },
      { $group: {
        _id: '$props.productId',
        title: { $last: '$props.title' },
        views: { $sum: { $cond: [{ $eq: ['$type', 'product_view'] }, 1, 0] } },
        carts: { $sum: { $cond: [{ $eq: ['$type', 'add_to_cart'] }, 1, 0] } },
      } },
      { $sort: { views: -1, carts: -1 } },
      { $limit: 12 },
    ]),
    // One row per session: where it came from and on what device (first event wins).
    TrackedEvent.aggregate<{ _id: { source: string; device: string }; n: number }>([
      { $match: match },
      { $sort: { ts: 1 } },
      { $group: { _id: '$sessionId', source: { $first: '$source' }, device: { $first: '$device' } } },
      { $group: { _id: { source: { $ifNull: ['$source', 'direct'] }, device: { $ifNull: ['$device', 'unknown'] } }, n: { $sum: 1 } } },
    ]),
    TrackedEvent.aggregate<{ _id: { source: string; campaign: string }; n: number }>([
      { $match: { ...match, 'utm.campaign': { $exists: true, $ne: null } } },
      { $group: { _id: { source: '$utm.source', campaign: '$utm.campaign', s: '$sessionId' } } },
      { $group: { _id: { source: '$_id.source', campaign: '$_id.campaign' }, n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 10 },
    ]),
    TrackedEvent.aggregate<{ visitors: number; identified: number }>([
      { $match: match },
      { $group: { _id: '$anonId', known: { $max: { $cond: [{ $ifNull: ['$customerKey', false] }, 1, 0] } } } },
      { $group: { _id: null, visitors: { $sum: 1 }, identified: { $sum: '$known' } } },
    ]),
    TrackedEvent.find({ workspaceId: ws }).sort({ ts: -1 }).limit(40).select('type path props device source customerKey ts').lean(),
    Order.countDocuments({ workspaceId: ws, placedAt: { $gte: since }, cancelledAt: null }),
  ]);

  const f = Object.fromEntries(funnelAgg.map((r) => [r._id, r.n])) as Partial<Record<EventType, number>>;
  const sessionsTotal = sessionAgg.reduce((s, r) => s + r.n, 0);
  const sources = new Map<string, number>();
  const devices = { mobile: 0, desktop: 0, tablet: 0, unknown: 0 };
  for (const r of sessionAgg) {
    sources.set(r._id.source, (sources.get(r._id.source) ?? 0) + r.n);
    const d = r._id.device as keyof typeof devices;
    devices[d in devices ? d : 'unknown'] += r.n;
  }

  return {
    days,
    totalEvents,
    activeNow: active.length,
    funnel: {
      sessions: sessionsTotal,
      productViews: f.product_view ?? 0,
      addToCart: f.add_to_cart ?? 0,
      checkout: f.checkout_started ?? 0,
      orders: f.order_placed ?? 0,
    },
    shopifyOrders,
    products: productAgg.map((p) => ({ id: String(p._id), title: p.title ?? `Product ${p._id}`, views: p.views, carts: p.carts })),
    sources: [...sources.entries()].map(([source, sessions]) => ({ source, sessions })).sort((a, b) => b.sessions - a.sessions).slice(0, 10),
    campaigns: campaignAgg.map((c) => ({ source: c._id.source ?? '', campaign: c._id.campaign ?? '', sessions: c.n })),
    devices,
    visitors: visitorAgg[0]?.visitors ?? 0,
    identified: visitorAgg[0]?.identified ?? 0,
    recent: recent.map((r) => {
      const p = (r.props ?? {}) as Record<string, unknown>;
      return {
        id: String(r._id), type: r.type, path: r.path,
        title: typeof p.title === 'string' ? p.title : undefined,
        query: typeof p.query === 'string' ? p.query : undefined,
        total: typeof p.total === 'number' ? p.total : undefined,
        device: r.device, source: r.source, identified: !!r.customerKey, ts: new Date(r.ts).toISOString(),
      };
    }),
  };
}
