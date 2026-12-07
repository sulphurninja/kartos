import 'server-only';
import mongoose from 'mongoose';
import { z } from 'zod';
import type Anthropic from '@anthropic-ai/sdk';
import { dbConnect } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { compareKpis } from '@/lib/commerce/kpis';
import { resolveRange } from '@/lib/analytics/range';
import { topProducts } from '@/lib/analytics/queries';
import { returnTotals, returnsByPincode } from '@/lib/analytics/returns';
import { compileSegment, describeRules } from '@/lib/segments/compile';
import { SEGMENT_FIELDS } from '@/lib/segments/fields';
import { TIERS, type Tier } from '@/lib/rfm/tiers';
import { maskPhone } from '@/lib/format';
import Checkout from '@/models/Checkout';
import Competitor from '@/models/Competitor';
import CompetitorEvent from '@/models/CompetitorEvent';
import Customer from '@/models/Customer';
import Order from '@/models/Order';
import type { SegmentRule } from '@/models/Segment';
import { listMoves } from './facts';
import type { PresetKey } from './moves';

/**
 * The agent chat's tools. Read tools query the workspace's own data and
 * return compact JSON. Write tools never write: they return a proposal the
 * merchant approves in the UI (see app/app/agent/actions.applyProposal).
 */
type BetaTool = Anthropic.Beta.Messages.BetaTool;

export type Proposal =
  | { kind: 'create_segment'; name: string; match: 'all' | 'any'; rules: SegmentRule[]; reason: string; count: number; description: string }
  | { kind: 'install_preset'; preset: PresetKey; reason: string };

const RANGE = { type: 'string', enum: ['today', '7d', '30d', '90d', '12m'], description: 'Time window. Defaults to 30d.' } as const;
const FIELD_IDS = SEGMENT_FIELDS.map((f) => f.id) as [string, ...string[]];
const RULES_SCHEMA = {
  type: 'array',
  description: `Segment rules. Fields: ${SEGMENT_FIELDS.map((f) => `${f.id} (${f.label}, ${f.kind})`).join('; ')}. Ops: number/money: gte|lte|eq; days: lte (within the last N days) | gte (more than N days ago); tier: in|ne with value an array of ${Object.keys(TIERS).join(', ')}; boolean: eq with "true"/"false".`,
  items: {
    type: 'object',
    properties: { field: { type: 'string', enum: FIELD_IDS }, op: { type: 'string', enum: ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in'] }, value: {} },
    required: ['field', 'op', 'value'],
  },
} as const;
const PRESETS: PresetKey[] = ['cart_recovery', 'cod_confirmation', 'review_request', 'second_order', 'winback', 'replenishment', 'welcome'];

export const AGENT_TOOLS: BetaTool[] = [
  { name: 'get_kpis', description: 'Net revenue, orders, AOV, repeat-order rate and COD share for a window, with the previous window of equal length for comparison.', input_schema: { type: 'object', properties: { range: RANGE } } },
  { name: 'top_products', description: 'Best-selling products by revenue or units in a window.', input_schema: { type: 'object', properties: { range: RANGE, sort: { type: 'string', enum: ['revenue', 'units'] }, limit: { type: 'integer', minimum: 1, maximum: 20 } } } },
  { name: 'segment_count', description: 'How many customers match a set of segment rules, and a plain-English description of them.', input_schema: { type: 'object', properties: { match: { type: 'string', enum: ['all', 'any'] }, rules: RULES_SCHEMA }, required: ['rules'] } },
  { name: 'list_moves', description: 'The agent moves currently open for this workspace: proposals derived from the data, with reasons and estimated impact.', input_schema: { type: 'object', properties: {} } },
  { name: 'customer_lookup', description: 'Find up to 5 customers by name, phone or email. Contact details are masked.', input_schema: { type: 'object', properties: { query: { type: 'string', minLength: 2, maxLength: 80 } }, required: ['query'] } },
  { name: 'cod_rto_summary', description: 'Cash-on-delivery share, RTO and refund rates, pending COD confirmations and the worst pincodes for a window.', input_schema: { type: 'object', properties: { range: RANGE } } },
  { name: 'abandoned_carts_summary', description: 'Abandoned, recovered and completed checkouts and their value over the last N days.', input_schema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 90 } } } },
  { name: 'ads_summary', description: 'Ad spend, clicks and impressions over the last 7 and 30 days, if ad data has been synced.', input_schema: { type: 'object', properties: {} } },
  { name: 'competitor_events', description: 'Recent competitor changes: price drops and rises, new products, sales, stock changes.', input_schema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 60 } } } },
  {
    name: 'propose_segment',
    description: 'Propose saving a customer segment. Nothing is saved until the merchant clicks Approve in the chat. Use after checking the size with segment_count.',
    input_schema: { type: 'object', properties: { name: { type: 'string', maxLength: 80 }, match: { type: 'string', enum: ['all', 'any'] }, rules: RULES_SCHEMA, reason: { type: 'string', maxLength: 300 } }, required: ['name', 'rules', 'reason'] },
  },
  {
    name: 'propose_journey',
    description: `Propose installing a preset WhatsApp journey (created as a draft for review). Nothing happens until the merchant approves. Presets: ${PRESETS.join(', ')}.`,
    input_schema: { type: 'object', properties: { preset: { type: 'string', enum: PRESETS }, reason: { type: 'string', maxLength: 300 } }, required: ['preset', 'reason'] },
  },
].map((t) => ({ ...t, eager_input_streaming: true }) as BetaTool);

export const TOOL_LABEL: Record<string, string> = {
  get_kpis: 'Reading revenue and orders', top_products: 'Ranking products', segment_count: 'Counting the audience', list_moves: 'Checking open moves',
  customer_lookup: 'Looking up customers', cod_rto_summary: 'Reading COD and RTO', abandoned_carts_summary: 'Reading abandoned carts', ads_summary: 'Reading ad results',
  competitor_events: 'Checking competitors', propose_segment: 'Drafting a segment', propose_journey: 'Drafting a journey',
};

const Range = z.enum(['today', '7d', '30d', '90d', '12m']).optional();
const Rule = z.object({ field: z.enum(FIELD_IDS), op: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in']), value: z.union([z.string().max(40), z.number(), z.boolean(), z.array(z.string().max(40)).max(12)]) });
const SCHEMAS = {
  get_kpis: z.object({ range: Range }),
  top_products: z.object({ range: Range, sort: z.enum(['revenue', 'units']).optional(), limit: z.number().int().min(1).max(20).optional() }),
  segment_count: z.object({ match: z.enum(['all', 'any']).optional(), rules: z.array(Rule).max(20) }),
  list_moves: z.object({}),
  customer_lookup: z.object({ query: z.string().min(2).max(80) }),
  cod_rto_summary: z.object({ range: Range }),
  abandoned_carts_summary: z.object({ days: z.number().int().min(1).max(90).optional() }),
  ads_summary: z.object({}),
  competitor_events: z.object({ days: z.number().int().min(1).max(60).optional() }),
  propose_segment: z.object({ name: z.string().min(1).max(80), match: z.enum(['all', 'any']).optional(), rules: z.array(Rule).min(1).max(20), reason: z.string().max(300) }),
  propose_journey: z.object({ preset: z.enum(PRESETS as [PresetKey, ...PresetKey[]]), reason: z.string().max(300) }),
} as const;

export class ToolInputError extends Error {}

const round = (n: number) => Math.round(n * 100) / 100;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function window(workspaceId: string, range?: string) {
  const tz = (await getSettings(workspaceId)).timezone || 'Asia/Kolkata';
  if (range === 'today') {
    const r = resolveRange({ range: '7d' }, tz);
    const start = new Date(r.end.getTime() - 86_400_000);
    return { start, end: new Date(), prevStart: new Date(start.getTime() - 86_400_000), label: 'today so far' };
  }
  const r = resolveRange({ range: range ?? '30d' }, tz);
  return { start: r.start, end: r.end, prevStart: r.prevStart, label: r.label };
}

/** Run one tool. Returns JSON-able data, plus a proposal for write tools. */
export async function runTool(workspaceId: string, name: string, input: unknown): Promise<{ result: unknown; proposal?: Proposal }> {
  await dbConnect();
  const schema = SCHEMAS[name as keyof typeof SCHEMAS];
  if (!schema) throw new ToolInputError(`Unknown tool ${name}`);
  const parsed = schema.safeParse(input ?? {});
  if (!parsed.success) throw new ToolInputError(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  const args = parsed.data as Record<string, unknown>;
  const ws = new mongoose.Types.ObjectId(workspaceId);

  switch (name) {
    case 'get_kpis': {
      const w = await window(workspaceId, args.range as string);
      const k = await compareKpis(workspaceId, w.start, w.end, w.prevStart);
      const f = (p: typeof k.current) => ({ revenue_inr: round(p.revenue), orders: p.orders, aov_inr: round(p.aov), repeat_order_rate: round(p.repeatRate), cod_share: round(p.codShare) });
      return { result: { window: w.label, current: f(k.current), previous_equal_window: f(k.previous) } };
    }
    case 'top_products': {
      const w = await window(workspaceId, args.range as string);
      const rows = await topProducts(workspaceId, w.start, w.end, (args.limit as number) ?? 10, (args.sort as 'revenue' | 'units') ?? 'revenue');
      return { result: { window: w.label, products: rows.map((r) => ({ title: r.title, units: r.units, revenue_inr: round(r.revenue), orders: r.orders })) } };
    }
    case 'segment_count': {
      const rules = args.rules as SegmentRule[];
      const match = (args.match as 'all' | 'any') ?? 'all';
      const count = await Customer.countDocuments(compileSegment(workspaceId, match, rules));
      return { result: { count, description: describeRules(rules, match) } };
    }
    case 'list_moves': {
      const moves = await listMoves(workspaceId);
      return { result: moves.map((m) => ({ id: m.id, area: m.area, title: m.title, why: m.why, impact: m.impact ?? null, action: m.action.label })) };
    }
    case 'customer_lookup': {
      const q = (args.query as string).trim();
      const digits = q.replace(/\D/g, '');
      const or: Record<string, unknown>[] = [{ name: { $regex: escape(q), $options: 'i' } }, { email: q.toLowerCase() }];
      if (digits.length >= 6) or.push({ phone: { $regex: escape(digits) } });
      const rows = await Customer.find({ workspaceId: ws, $or: or }).sort({ 'stats.totalSpent': -1 }).limit(5).select('name phone stats rfm').lean();
      return {
        result: rows.map((c) => ({
          id: String(c._id), name: c.name ?? null, phone: maskPhone(c.phone) || null, tier: c.rfm?.tier ? TIERS[c.rfm.tier as Tier].label : null,
          orders: c.stats?.ordersCount ?? 0, spent_inr: round(c.stats?.totalSpent ?? 0), cod_orders: c.stats?.codOrders ?? 0, rto_orders: c.stats?.rtoOrders ?? 0,
          last_order: c.stats?.lastOrderAt?.toISOString().slice(0, 10) ?? null, link: `/app/customers/${c._id}`,
        })),
      };
    }
    case 'cod_rto_summary': {
      const w = await window(workspaceId, (args.range as string) ?? '90d');
      const [t, pins, pending, settings] = await Promise.all([
        returnTotals(workspaceId, w.start, w.end),
        returnsByPincode(workspaceId, w.start, w.end),
        Order.countDocuments({ workspaceId: ws, 'codConfirmation.status': 'pending', cancelledAt: null }),
        getSettings(workspaceId),
      ]);
      const rate = (a: number, b: number) => (b ? round(a / b) : null);
      return {
        result: {
          window: w.label, orders: t.orders, cod_orders: t.cod, cod_share: rate(t.cod, t.orders), rto: t.rto, rto_rate: rate(t.rto, t.orders), cod_rto_rate: rate(t.codRto, t.cod),
          refunded_orders: t.refunded, refund_value_inr: round(t.refundValue), estimated_rto_cost_inr: t.rto * settings.cod.rtoCost, rto_cost_per_order_inr: settings.cod.rtoCost,
          pending_cod_confirmations: pending, blocked_pincodes: settings.cod.blockedPincodes.length,
          worst_pincodes: pins.slice(0, 8).map((p) => ({ pincode: p.key, orders: p.orders, rto: p.rto, blocked: settings.cod.blockedPincodes.includes(p.key) })),
        },
      };
    }
    case 'abandoned_carts_summary': {
      const days = (args.days as number) ?? 7;
      const since = new Date(Date.now() - days * 86_400_000);
      const rows = await Checkout.aggregate<{ _id: string; count: number; value: number }>([
        { $match: { workspaceId: ws, createdAt: { $gte: since } } },
        { $group: { _id: '$status', count: { $sum: 1 }, value: { $sum: '$total' } } },
      ]);
      return { result: { days, by_status: Object.fromEntries(rows.map((r) => [r._id, { count: r.count, value_inr: round(r.value) }])) } };
    }
    case 'ads_summary': {
      const db = mongoose.connection.db;
      const exists = db ? await db.listCollections({ name: 'adinsights' }, { nameOnly: true }).hasNext() : false;
      if (!db || !exists) return { result: { available: false, note: 'No ad data synced. Connect Meta in Integrations.' } };
      const agg = async (days: number) => (await db.collection('adinsights').aggregate([
        { $match: { workspaceId: ws, date: { $gte: new Date(Date.now() - days * 86_400_000) } } },
        { $group: { _id: null, spend: { $sum: { $ifNull: ['$spend', 0] } }, clicks: { $sum: { $ifNull: ['$clicks', 0] } }, impressions: { $sum: { $ifNull: ['$impressions', 0] } } } },
      ]).toArray())[0] ?? { spend: 0, clicks: 0, impressions: 0 };
      const [d7, d30] = await Promise.all([agg(7), agg(30)]);
      return { result: { available: true, last_7_days: { spend_inr: d7.spend, clicks: d7.clicks, impressions: d7.impressions }, last_30_days: { spend_inr: d30.spend, clicks: d30.clicks, impressions: d30.impressions } } };
    }
    case 'competitor_events': {
      const days = (args.days as number) ?? 7;
      const events = await CompetitorEvent.find({ workspaceId: ws, at: { $gte: new Date(Date.now() - days * 86_400_000) } }).sort({ at: -1 }).limit(25).lean();
      const comps = await Competitor.find({ workspaceId: ws, _id: { $in: [...new Set(events.map((e) => String(e.competitorId)))] } }).select('name').lean();
      const name = new Map(comps.map((c) => [String(c._id), c.name]));
      return { result: events.map((e) => ({ competitor: name.get(String(e.competitorId)) ?? 'Unknown', kind: e.kind, title: e.title, before_inr: e.before ?? null, after_inr: e.after ?? null, at: e.at.toISOString().slice(0, 10) })) };
    }
    case 'propose_segment': {
      const rules = args.rules as SegmentRule[];
      const match = (args.match as 'all' | 'any') ?? 'all';
      const count = await Customer.countDocuments(compileSegment(workspaceId, match, rules));
      const description = describeRules(rules, match);
      return {
        result: { status: 'shown_to_merchant_for_approval', count, description, note: 'Not saved yet. The merchant approves or ignores it in the chat.' },
        proposal: { kind: 'create_segment', name: args.name as string, match, rules, reason: args.reason as string, count, description },
      };
    }
    case 'propose_journey':
      return {
        result: { status: 'shown_to_merchant_for_approval', note: 'Not installed yet. On approval it is created as a draft journey for review.' },
        proposal: { kind: 'install_preset', preset: args.preset as PresetKey, reason: args.reason as string },
      };
  }
  throw new ToolInputError(`Unknown tool ${name}`);
}
