'use server';

import mongoose from 'mongoose';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { audit } from '@/lib/audit';
import { compileSegment, describeRules } from '@/lib/segments/compile';
import { SEGMENT_FIELDS } from '@/lib/segments/fields';
import Customer from '@/models/Customer';
import Segment, { type SegmentRule } from '@/models/Segment';
import { SEGMENT_TEMPLATES } from './templates';

const FIELD_IDS = SEGMENT_FIELDS.map((f) => f.id) as [string, ...string[]];
const RuleSchema = z.object({
  field: z.enum(FIELD_IDS),
  op: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in']),
  value: z.union([z.string().max(40), z.number(), z.boolean(), z.array(z.string().max(40)).max(12)]),
});
const RulesSchema = z.array(RuleSchema).max(20);

function parseRules(raw: unknown): SegmentRule[] {
  const parsed = RulesSchema.safeParse(raw);
  if (!parsed.success) throw new Error('Those rules are not valid.');
  return parsed.data as SegmentRule[];
}

/** Live audience size for the builder. Read-only. */
export async function previewSegment(match: 'all' | 'any', rules: unknown): Promise<ActionResult<{ count: number; description: string }>> {
  return action(async () => {
    const ctx = await requireWorkspace();
    const r = parseRules(rules);
    const m = match === 'any' ? 'any' : 'all';
    const count = await Customer.countDocuments(compileSegment(ctx.workspaceId, m, r));
    return { ok: true, data: { count, description: describeRules(r, m) } };
  });
}

/** Create (id = null) or update a segment from the builder form. */
export async function saveSegment(id: string | null, fd: FormData): Promise<ActionResult<{ id: string }>> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const name = String(fd.get('name') ?? '').trim().slice(0, 80);
    if (!name) return { ok: false, error: 'Give the segment a name.' };
    const match = fd.get('match') === 'any' ? 'any' : 'all';
    let rules: SegmentRule[];
    try { rules = parseRules(JSON.parse(String(fd.get('rules') ?? '[]'))); } catch { return { ok: false, error: 'Those rules are not valid.' }; }
    if (!rules.length) return { ok: false, error: 'Add at least one rule.' };
    const count = await Customer.countDocuments(compileSegment(ctx.workspaceId, match, rules));
    const description = describeRules(rules, match);
    const doc = { name, match, rules, description, cachedCount: count, cachedAt: new Date() };

    let segId: string;
    if (id) {
      if (!mongoose.isValidObjectId(id)) return { ok: false, error: 'Segment not found.' };
      const res = await Segment.updateOne({ _id: id, workspaceId: ctx.ws }, { $set: doc });
      if (!res.matchedCount) return { ok: false, error: 'Segment not found.' };
      segId = id;
    } else {
      const created = await Segment.create({ ...doc, workspaceId: ctx.ws, createdBy: new mongoose.Types.ObjectId(ctx.userId) });
      segId = String(created._id);
    }
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, id ? 'segment.updated' : 'segment.created', name, description);
    revalidatePath('/app/segments');
    return { ok: true, message: `Saved · ${count.toLocaleString('en-IN')} customers`, data: { id: segId } };
  });
}

export async function saveTemplate(key: string): Promise<ActionResult<{ id: string }>> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const t = SEGMENT_TEMPLATES.find((x) => x.key === key);
    if (!t) return { ok: false, error: 'Unknown template.' };
    const existing = await Segment.findOne({ workspaceId: ctx.ws, name: t.name }).select('_id').lean();
    if (existing) return { ok: true, message: `${t.name} is already saved`, data: { id: String(existing._id) } };
    const count = await Customer.countDocuments(compileSegment(ctx.workspaceId, t.match, t.rules));
    const created = await Segment.create({
      workspaceId: ctx.ws, name: t.name, match: t.match, rules: t.rules, description: describeRules(t.rules, t.match),
      cachedCount: count, cachedAt: new Date(), createdBy: new mongoose.Types.ObjectId(ctx.userId),
    });
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'segment.created', t.name, 'From template');
    revalidatePath('/app/segments');
    return { ok: true, message: `${t.name} saved · ${count.toLocaleString('en-IN')} customers`, data: { id: String(created._id) } };
  });
}

export async function deleteSegment(id: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    if (!mongoose.isValidObjectId(id)) return { ok: false, error: 'Segment not found.' };
    const seg = await Segment.findOneAndDelete({ _id: id, workspaceId: ctx.ws }).lean();
    if (!seg) return { ok: false, error: 'Segment not found.' };
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'segment.deleted', seg.name);
    revalidatePath('/app/segments');
    return { ok: true, message: 'Segment deleted' };
  });
}

/** Recount every segment in the workspace (bounded to 200 segments). */
export async function refreshCounts(): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const segs = await Segment.find({ workspaceId: ctx.ws }).select('match rules').limit(200).lean();
    for (const s of segs) {
      const count = await Customer.countDocuments(compileSegment(ctx.workspaceId, s.match, s.rules));
      await Segment.updateOne({ _id: s._id }, { $set: { cachedCount: count, cachedAt: new Date() } });
    }
    revalidatePath('/app/segments');
    return { ok: true, message: 'Counts refreshed' };
  });
}
