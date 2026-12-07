'use server';

import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import mongoose from 'mongoose';
import { z } from 'zod';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { audit } from '@/lib/audit';
import { AiUnavailableError } from '@/lib/ai/claude';
import { updateSettings } from '@/lib/settings';
import { generateCopy, startMedia } from '@/lib/studio/generate';
import { ANGLES, CHANNELS, LANGS, parseSource } from '@/lib/studio/prompt';
import AdInsight from '@/models/AdInsight';
import AdCreative from '@/models/AdCreative';
import Creative, { FORMATS } from '@/models/Creative';

const ids = <T extends ReadonlyArray<{ id: string }>>(l: T) => l.map((x) => x.id) as [T[number]['id'], ...T[number]['id'][]];
const opt = (v: FormDataEntryValue | null) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

const CopyInput = z.object({
  productId: z.string().max(40).optional(),
  freeText: z.string().max(1500).optional(),
  angle: z.enum(ids(ANGLES)),
  channel: z.enum(ids(CHANNELS)),
  language: z.enum(ids(LANGS)),
  count: z.coerce.number().int().min(3).max(5),
  competitorId: z.string().max(40).optional(),
  competitorNote: z.string().max(800).optional(),
  occasion: z.string().max(80).optional(),
  source: z.string().max(80).optional(),
});

/** Resolve "ad:<id>" into the fatigued ad's copy, from our own synced data. */
async function replacingFor(ws: mongoose.Types.ObjectId, source?: string) {
  const s = parseSource(source);
  if (s?.type !== 'ad') return undefined;
  const [ins, cr] = await Promise.all([
    AdInsight.findOne({ workspaceId: ws, adId: s.id }).sort({ date: -1 }).select('adName').lean(),
    AdCreative.findOne({ workspaceId: ws, adId: s.id }).select('adName title body').lean(),
  ]);
  if (!ins && !cr) return undefined;
  return { name: ins?.adName ?? cr?.adName ?? s.id, headline: cr?.title, body: cr?.body };
}

export async function createCopy(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const parsed = CopyInput.safeParse({
      productId: opt(fd.get('productId')), freeText: opt(fd.get('freeText')), angle: fd.get('angle'), channel: fd.get('channel'),
      language: fd.get('language'), count: fd.get('count') ?? 4, competitorId: opt(fd.get('competitorId')), competitorNote: opt(fd.get('competitorNote')),
      occasion: opt(fd.get('occasion')), source: opt(fd.get('source')),
    });
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the form.' };
    const replacing = await replacingFor(ctx.ws, parsed.data.source);
    try {
      const r = await generateCopy(ctx.workspaceId, ctx.userId, { ...parsed.data, replacing });
      await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'studio.copy_generated', parsed.data.channel, `${r.variants} variants`);
      revalidatePath('/app/studio');
      return { ok: true, message: `${r.variants} variants ready below` };
    } catch (err) {
      if (err instanceof AiUnavailableError) return { ok: false, error: err.message };
      throw err;
    }
  });
}

const MediaInput = z.object({
  kind: z.enum(['image', 'video']),
  productId: z.string().max(40).optional(),
  referenceUrl: z.string().url('The reference must be a public image URL.').max(2000).refine((u) => u.startsWith('https://'), 'The reference image must be an https URL.').optional(),
  direction: z.string().max(800).optional(),
  angle: z.enum(ids(ANGLES)).optional(),
  format: z.enum(FORMATS),
  batch: z.coerce.number().refine((n) => n === 1 || n === 4).optional(),
  duration: z.coerce.number().int().min(4).max(10).optional(),
  source: z.string().max(80).optional(),
});

export async function createMedia(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const parsed = MediaInput.safeParse({
      kind: fd.get('kind'), productId: opt(fd.get('productId')), referenceUrl: opt(fd.get('referenceUrl')), direction: opt(fd.get('direction')),
      angle: opt(fd.get('angle')), format: fd.get('format') ?? 'square', batch: opt(fd.get('batch')), duration: opt(fd.get('duration')), source: opt(fd.get('source')),
    });
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the form.' };
    const { batch, ...rest } = parsed.data;
    const r = await startMedia(ctx.workspaceId, ctx.userId, { ...rest, batch: batch === 4 ? 4 : 1 });
    if (r.ok && r.run) after(r.run);
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, `studio.${parsed.data.kind}_requested`, parsed.data.format, r.ok ? undefined : r.error);
    revalidatePath('/app/studio');
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, message: parsed.data.kind === 'image' ? 'Generating. Images usually take under a minute.' : 'Generating. Videos take a few minutes.' };
  });
}

export async function deleteCreative(id: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    if (!mongoose.isValidObjectId(id)) return { ok: false, error: 'Not found' };
    const r = await Creative.deleteOne({ _id: id, workspaceId: ctx.ws });
    if (!r.deletedCount) return { ok: false, error: 'Not found' };
    revalidatePath('/app/studio');
    return { ok: true, message: 'Deleted' };
  });
}

const BrandInput = z.object({ voice: z.string().max(400), audience: z.string().max(400), usp: z.string().max(400) });

export async function saveBrandVoice(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const parsed = BrandInput.safeParse({ voice: String(fd.get('voice') ?? '').trim(), audience: String(fd.get('audience') ?? '').trim(), usp: String(fd.get('usp') ?? '').trim() });
    if (!parsed.success) return { ok: false, error: 'Keep each field under 400 characters.' };
    await updateSettings(ctx.workspaceId, 'brand', parsed.data);
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'settings.brand_voice', 'Brand voice');
    revalidatePath('/app/studio');
    return { ok: true, message: 'Brand voice saved' };
  });
}
