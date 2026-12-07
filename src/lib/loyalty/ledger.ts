import 'server-only';
import { randomBytes } from 'crypto';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { createShopifyDiscount } from '@/lib/offers/shopify';
import Customer from '@/models/Customer';
import LoyaltyLedger, { type ILoyaltyLedger } from '@/models/LoyaltyLedger';
import Order from '@/models/Order';
import { planExpiry, pointsForOrder, redeemProblem, rupeesFor, type Program } from './points';

/**
 * The loyalty ledger. All writes are idempotent through the unique
 * (workspaceId, ref) index, so webhooks and events can repeat safely.
 */
const DAY = 86_400_000;
const oid = (id: string) => new mongoose.Types.ObjectId(id);
const isDup = (e: unknown) => (e as { code?: number })?.code === 11000;

export interface Who { shop: string; customerKey: string }
type By = ILoyaltyLedger['by'];

export async function getProgram(workspaceId: string): Promise<Program> {
  return (await getSettings(workspaceId)).loyalty;
}

async function insert(doc: Partial<ILoyaltyLedger>): Promise<boolean> {
  try { await LoyaltyLedger.create(doc); return true; } catch (e) { if (isDup(e)) return false; throw e; }
}

async function findOrder(workspaceId: string, orderId: string) {
  const ws = oid(workspaceId);
  const or: Record<string, unknown>[] = [{ orderId }];
  if (mongoose.isValidObjectId(orderId)) or.push({ _id: new mongoose.Types.ObjectId(orderId) });
  return Order.findOne({ workspaceId: ws, $or: or }).select('shop orderId customerKey total refundedTotal cancelledAt placedAt').lean();
}

const orderRef = (o: { shop: string; orderId: string }) => `${o.shop}:${o.orderId}`;

/** Earn points for an order. No-op when the program is off, the order is cancelled or already credited. */
export async function earnForOrder(workspaceId: string, orderId: string): Promise<number> {
  await dbConnect();
  const program = await getProgram(workspaceId);
  if (!program.enabled) return 0;
  const o = await findOrder(workspaceId, orderId);
  if (!o?.customerKey || o.cancelledAt) return 0;
  const pts = pointsForOrder((o.total ?? 0) - (o.refundedTotal ?? 0), program);
  if (!pts) return 0;
  const at = o.placedAt ?? new Date();
  const ok = await insert({
    workspaceId: oid(workspaceId), shop: o.shop, customerKey: o.customerKey, kind: 'earn', points: pts,
    ref: `earn:${orderRef(o)}`, orderId: o.orderId, at,
    expiresAt: program.expiryDays > 0 ? new Date(at.getTime() + program.expiryDays * DAY) : undefined,
    by: { kind: 'system', label: 'Order placed' },
  });
  return ok ? pts : 0;
}

/**
 * Bring an order's points in line with its current state: a cancelled order
 * keeps none, a refunded one keeps points on what was not refunded. Safe to
 * call repeatedly (e.g. from the Shopify orders/cancelled and refunds/create
 * webhooks). Returns the points reversed by this call.
 */
export async function reconcileOrderPoints(workspaceId: string, orderId: string): Promise<number> {
  await dbConnect();
  const o = await findOrder(workspaceId, orderId);
  if (!o?.customerKey) return 0;
  const ws = oid(workspaceId);
  const key = orderRef(o);
  const entries = await LoyaltyLedger.find({ workspaceId: ws, ref: { $in: [`earn:${key}`] } }).lean();
  const earned = entries.reduce((s, e) => s + e.points, 0);
  if (!earned) return 0;
  const reversedRows = await LoyaltyLedger.find({ workspaceId: ws, kind: 'reverse', orderId: o.orderId, shop: o.shop }).select('points').lean();
  const reversed = -reversedRows.reduce((s, e) => s + e.points, 0);
  const program = await getProgram(workspaceId);
  const keep = o.cancelledAt ? 0 : Math.min(earned, pointsForOrder((o.total ?? 0) - (o.refundedTotal ?? 0), program));
  const delta = earned - keep - reversed;
  if (delta <= 0) return 0;
  const ok = await insert({
    workspaceId: ws, shop: o.shop, customerKey: o.customerKey, kind: 'reverse', points: -delta,
    ref: `reverse:${key}:${reversed + delta}`, orderId: o.orderId, at: new Date(),
    by: { kind: 'system', label: o.cancelledAt ? 'Order cancelled' : 'Order refunded' },
  });
  return ok ? delta : 0;
}

/** Write any lapsed-points entries for one customer. */
export async function settleExpiryFor(workspaceId: string, who: Who, now = new Date()) {
  const ws = oid(workspaceId);
  const rows = await LoyaltyLedger.find({ workspaceId: ws, shop: who.shop, customerKey: who.customerKey }).select('ref kind points at orderId expiresAt').lean();
  if (!rows.some((r) => r.expiresAt && r.expiresAt <= now)) return;
  const existing = new Set(rows.filter((r) => r.kind === 'expire').map((r) => r.ref));
  for (const x of planExpiry(rows, now)) {
    const ref = `expire:${x.lotRef}`;
    if (existing.has(ref)) continue;
    await insert({ workspaceId: ws, shop: who.shop, customerKey: who.customerKey, kind: 'expire', points: -x.points, ref, at: x.at, by: { kind: 'system', label: 'Points expired' } });
  }
  await LoyaltyLedger.updateMany({ workspaceId: ws, shop: who.shop, customerKey: who.customerKey, expiresAt: { $lte: now }, expirySettled: { $ne: true } }, { $set: { expirySettled: true } });
}

/**
 * Process expiry for up to `limit` customers with lapsed credits. Bounded,
 * idempotent, suitable for a job (e.g. daily) or a page load.
 */
export async function expireLoyaltyPoints(workspaceId?: string, limit = 200, now = new Date()): Promise<string> {
  await dbConnect();
  const match: Record<string, unknown> = { kind: { $in: ['earn', 'adjust'] }, points: { $gt: 0 }, expiresAt: { $lte: now }, expirySettled: { $ne: true } };
  if (workspaceId) match.workspaceId = oid(workspaceId);
  const due = await LoyaltyLedger.aggregate<{ _id: { ws: mongoose.Types.ObjectId; shop: string; k: string } }>([
    { $match: match },
    { $group: { _id: { ws: '$workspaceId', shop: '$shop', k: '$customerKey' } } },
    { $limit: limit },
  ]);
  for (const d of due) await settleExpiryFor(String(d._id.ws), { shop: d._id.shop, customerKey: d._id.k }, now);
  return `${due.length} customers settled`;
}

export async function getBalance(workspaceId: string, who: Who): Promise<number> {
  await dbConnect();
  await settleExpiryFor(workspaceId, who);
  const [r] = await LoyaltyLedger.aggregate<{ points: number }>([
    { $match: { workspaceId: oid(workspaceId), shop: who.shop, customerKey: who.customerKey } },
    { $group: { _id: null, points: { $sum: '$points' } } },
  ]);
  return Math.max(0, r?.points ?? 0);
}

export async function getLedger(workspaceId: string, who: Who, limit = 50) {
  await dbConnect();
  return LoyaltyLedger.find({ workspaceId: oid(workspaceId), shop: who.shop, customerKey: who.customerKey }).sort({ at: -1 }).limit(limit).lean();
}

/** Manual credit or debit by a team member. Debits cannot take a balance below zero. */
export async function adjustPoints(workspaceId: string, who: Who, points: number, note: string, by: By): Promise<number> {
  await dbConnect();
  if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 1_000_000) throw new Error('Enter a whole number of points (not zero).');
  const program = await getProgram(workspaceId);
  if (points < 0) {
    const bal = await getBalance(workspaceId, who);
    if (-points > bal) throw new Error(`Only ${bal.toLocaleString('en-IN')} points are available to remove.`);
  }
  await insert({
    workspaceId: oid(workspaceId), shop: who.shop, customerKey: who.customerKey, kind: 'adjust', points,
    ref: `adjust:${randomBytes(9).toString('base64url')}`, note: note.slice(0, 200), at: new Date(), by,
    expiresAt: points > 0 && program.expiryDays > 0 ? new Date(Date.now() + program.expiryDays * DAY) : undefined,
  });
  return getBalance(workspaceId, who);
}

/**
 * Redeem points for a single-use Shopify discount code worth points x ₹/point.
 * The debit is written first (so two clicks can't spend the same points),
 * then rolled back if Shopify refuses the code.
 */
export async function redeemPoints(workspaceId: string, who: Who, points: number, by: By): Promise<{ code: string; rupees: number }> {
  await dbConnect();
  const program = await getProgram(workspaceId);
  const balance = await getBalance(workspaceId, who);
  const problem = redeemProblem(points, balance, program);
  if (problem) throw new Error(problem);
  const rupees = rupeesFor(points, program);
  const code = `PTS-${randomBytes(4).toString('hex').toUpperCase()}`;
  const ref = `redeem:${code}`;
  await LoyaltyLedger.create({ workspaceId: oid(workspaceId), shop: who.shop, customerKey: who.customerKey, kind: 'redeem', points: -points, ref, code, rupees, at: new Date(), by });
  // Re-check after the write: a concurrent redemption may have landed first.
  const raw = await LoyaltyLedger.aggregate<{ p: number }>([{ $match: { workspaceId: oid(workspaceId), shop: who.shop, customerKey: who.customerKey } }, { $group: { _id: null, p: { $sum: '$points' } } }]);
  if ((raw[0]?.p ?? 0) < 0) {
    await LoyaltyLedger.deleteOne({ workspaceId: oid(workspaceId), ref });
    throw new Error('Not enough points: another redemption just used them.');
  }
  try {
    const r = await createShopifyDiscount(workspaceId, {
      title: `Loyalty: ${points.toLocaleString('en-IN')} points`, code, kind: 'fixed', value: rupees,
      usageLimit: 1, oncePerCustomer: true, purpose: 'loyalty',
    }, by?.userId ? String(by.userId) : undefined);
    await LoyaltyLedger.updateOne({ workspaceId: oid(workspaceId), ref }, { $set: { offerId: r.offerId, code: r.code } });
    return { code: r.code, rupees };
  } catch (err) {
    await LoyaltyLedger.deleteOne({ workspaceId: oid(workspaceId), ref });
    throw new Error(`Shopify did not create the code, so no points were spent. ${err instanceof Error ? err.message : ''}`.trim());
  }
}

/** Program-level numbers for the Loyalty page. */
export async function loyaltyOverview(workspaceId: string, now = new Date()) {
  await dbConnect();
  const ws = oid(workspaceId);
  const since = new Date(now.getTime() - 180 * DAY);
  const [balances, monthly, recent] = await Promise.all([
    LoyaltyLedger.aggregate<{ enrolled: number; outstanding: number; holders: number }>([
      { $match: { workspaceId: ws } },
      { $group: { _id: { s: '$shop', k: '$customerKey' }, p: { $sum: '$points' } } },
      { $group: { _id: null, enrolled: { $sum: 1 }, outstanding: { $sum: { $max: ['$p', 0] } }, holders: { $sum: { $cond: [{ $gt: ['$p', 0] }, 1, 0] } } } },
    ]),
    LoyaltyLedger.aggregate<{ _id: string; earned: number; redeemed: number; expired: number }>([
      { $match: { workspaceId: ws, at: { $gte: since } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$at', timezone: 'Asia/Kolkata' } },
          earned: { $sum: { $cond: [{ $gt: ['$points', 0] }, '$points', 0] } },
          redeemed: { $sum: { $cond: [{ $eq: ['$kind', 'redeem'] }, { $multiply: ['$points', -1] }, 0] } },
          expired: { $sum: { $cond: [{ $eq: ['$kind', 'expire'] }, { $multiply: ['$points', -1] }, 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    LoyaltyLedger.find({ workspaceId: ws }).sort({ at: -1 }).limit(25).lean(),
  ]);
  const top = await LoyaltyLedger.aggregate<{ _id: { s: string; k: string }; p: number }>([
    { $match: { workspaceId: ws } },
    { $group: { _id: { s: '$shop', k: '$customerKey' }, p: { $sum: '$points' } } },
    { $match: { p: { $gt: 0 } } },
    { $sort: { p: -1 } },
    { $limit: 10 },
  ]);
  const keys = [...top.map((t) => t._id), ...recent.map((r) => ({ s: r.shop ?? '', k: r.customerKey }))];
  const people = keys.length
    ? await Customer.find({ workspaceId: ws, $or: keys.map((x) => ({ shop: x.s, customerKey: x.k })) }).select('name phone shop customerKey').lean()
    : [];
  const person = (s: string | undefined, k: string) => people.find((p) => p.shop === s && p.customerKey === k);
  return {
    enrolled: balances[0]?.enrolled ?? 0,
    holders: balances[0]?.holders ?? 0,
    outstanding: balances[0]?.outstanding ?? 0,
    monthly,
    top: top.map((t) => ({ points: t.p, customer: person(t._id.s, t._id.k), customerKey: t._id.k })),
    recent: recent.map((r) => ({ ...r, customer: person(r.shop, r.customerKey) })),
  };
}

/** Resolve a Customer _id to the ledger identity, scoped to the workspace. */
export async function whoFor(workspaceId: string, customerId: string): Promise<Who & { name?: string }> {
  await dbConnect();
  if (!mongoose.isValidObjectId(customerId)) throw new Error('Customer not found.');
  const c = await Customer.findOne({ _id: customerId, workspaceId: oid(workspaceId) }).select('shop customerKey name').lean();
  if (!c) throw new Error('Customer not found.');
  return { shop: c.shop, customerKey: c.customerKey, name: c.name };
}
