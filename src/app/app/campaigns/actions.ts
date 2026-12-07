'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import mongoose from 'mongoose';
import { z } from 'zod';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { audit } from '@/lib/audit';
import { countAudience } from '@/lib/campaigns/audience';
import { zonedToUtc } from '@/lib/campaigns/time';
import { loadTemplates } from '@/lib/automation/templates';
import { getSettings } from '@/lib/settings';
import { firstIssue } from '@/lib/automation/schema';
import Campaign from '@/models/Campaign';
import Segment from '@/models/Segment';

const actor = (ctx: { userId: string; email: string }) => ({ kind: 'user' as const, userId: ctx.userId, label: ctx.email });

const audienceSchema = z.object({
  kind: z.enum(['segment', 'all']),
  segmentId: z.string().optional(),
});

const campaignSchema = z.object({
  name: z.string().trim().min(1, 'Name the campaign').max(80),
  audience: audienceSchema,
  template: z.string().trim().min(1, 'Choose a template').max(200),
  language: z.string().trim().max(20).optional(),
  params: z.array(z.string().max(300)).max(20),
  buttonUrl: z.string().trim().max(300).optional(),
  discountCode: z.string().trim().max(40).regex(/^[A-Za-z0-9_-]*$/, 'Discount codes are letters, numbers, - and _').optional(),
  when: z.enum(['now', 'later']),
  scheduledAt: z.string().optional(),
});

function resolveAudience(ws: mongoose.Types.ObjectId, a: z.infer<typeof audienceSchema>) {
  if (a.kind === 'all') return Promise.resolve({ kind: 'all' as const, label: 'All customers with a phone' });
  if (!a.segmentId || !mongoose.Types.ObjectId.isValid(a.segmentId)) throw new Error('Choose a segment.');
  return Segment.findOne({ _id: new mongoose.Types.ObjectId(a.segmentId), workspaceId: ws }).select('name').lean().then((s) => {
    if (!s) throw new Error('That segment no longer exists.');
    return { kind: 'segment' as const, segmentId: s._id as mongoose.Types.ObjectId, label: s.name };
  });
}

/** Live audience size for the form. */
export async function previewAudience(input: unknown): Promise<ActionResult<{ count: number }>> {
  return action(async () => {
    const ctx = await requireWorkspace();
    const a = audienceSchema.parse(input);
    const aud = await resolveAudience(ctx.ws, a);
    const count = await countAudience(ctx.workspaceId, aud);
    return { ok: true, data: { count: count ?? 0 } };
  });
}

export async function createCampaign(input: unknown): Promise<ActionResult> {
  let id: string;
  try {
    const ctx = await requireWorkspace('member');
    const parsed = campaignSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    const v = parsed.data;

    const t = await loadTemplates(ctx.workspaceId);
    if (!t.connected) return { ok: false, error: 'Connect Zaptick before sending campaigns.' };
    if (!t.templates) return { ok: false, error: `Could not load your Zaptick templates: ${t.error}` };
    const tpl = t.templates.find((x) => x.name === v.template && (!v.language || !x.language || x.language === v.language));
    if (!tpl) return { ok: false, error: `“${v.template}” is not an approved template.` };
    const params = v.params.slice(0, tpl.variables);
    if (params.filter((p) => p.trim()).length < tpl.variables) return { ok: false, error: `Fill all ${tpl.variables} variables.` };
    if (tpl.hasUrlButton && !v.buttonUrl) return { ok: false, error: 'Set the link for the template’s button.' };
    if (params.some((p) => p.includes('{{discount_code}}')) && !v.discountCode) return { ok: false, error: 'Enter the discount code the message mentions.' };

    const settings = await getSettings(ctx.workspaceId);
    let scheduledAt = new Date();
    if (v.when === 'later') {
      const at = v.scheduledAt ? zonedToUtc(v.scheduledAt, settings.timezone) : null;
      if (!at) return { ok: false, error: 'Pick a date and time.' };
      if (at.getTime() < Date.now() - 60_000) return { ok: false, error: 'That time has passed.' };
      if (at.getTime() > Date.now() + 90 * 86_400_000) return { ok: false, error: 'Schedule within the next 90 days.' };
      scheduledAt = at;
    }

    const audience = await resolveAudience(ctx.ws, v.audience);
    const size = await countAudience(ctx.workspaceId, audience);
    if (!size) return { ok: false, error: 'This audience has no customers with a phone number.' };

    const doc = await Campaign.create({
      workspaceId: ctx.ws, name: v.name, channel: 'whatsapp', audience,
      template: tpl.name, language: tpl.language, params, buttonUrl: v.buttonUrl || undefined, discountCode: v.discountCode || undefined,
      status: 'scheduled', scheduledAt, counts: { audience: size, sent: 0, failed: 0, skipped: 0, converted: 0, revenue: 0 },
      attributionDays: 7, createdBy: new mongoose.Types.ObjectId(ctx.userId),
    });
    id = String(doc._id);
    await audit(ctx.workspaceId, actor(ctx), 'campaign.scheduled', v.name, `${size} customers · ${tpl.name}`);
    revalidatePath('/app/campaigns');
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not create the campaign.' };
  }
  redirect(`/app/campaigns/${id}`);
}

async function own(ws: mongoose.Types.ObjectId, id: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) throw new Error('Campaign not found.');
  const c = await Campaign.findOne({ _id: new mongoose.Types.ObjectId(id), workspaceId: ws });
  if (!c) throw new Error('Campaign not found.');
  return c;
}

export async function pauseCampaign(id: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const c = await own(ctx.ws, id);
    const res = await Campaign.updateOne({ _id: c._id, status: { $in: ['scheduled', 'sending'] } }, { $set: { status: 'paused' } });
    if (!res.modifiedCount) return { ok: false, error: 'Only scheduled or sending campaigns can be paused.' };
    await audit(ctx.workspaceId, actor(ctx), 'campaign.paused', c.name);
    revalidatePath(`/app/campaigns/${id}`);
    return { ok: true, message: 'Paused. Messages already sent stay sent.' };
  });
}

export async function resumeCampaign(id: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const c = await own(ctx.ws, id);
    const res = await Campaign.updateOne({ _id: c._id, status: 'paused' }, { $set: { status: 'scheduled', scheduledAt: new Date(), lastError: null } });
    if (!res.modifiedCount) return { ok: false, error: 'Only paused campaigns can be resumed.' };
    await audit(ctx.workspaceId, actor(ctx), 'campaign.resumed', c.name);
    revalidatePath(`/app/campaigns/${id}`);
    return { ok: true, message: 'Resumed. Sending picks up where it stopped.' };
  });
}

export async function cancelCampaign(id: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const c = await own(ctx.ws, id);
    const res = await Campaign.updateOne({ _id: c._id, status: { $in: ['draft', 'scheduled', 'sending', 'paused'] } }, { $set: { status: 'cancelled', finishedAt: new Date() } });
    if (!res.modifiedCount) return { ok: false, error: 'This campaign has already finished.' };
    await audit(ctx.workspaceId, actor(ctx), 'campaign.cancelled', c.name);
    revalidatePath(`/app/campaigns/${id}`);
    revalidatePath('/app/campaigns');
    return { ok: true, message: 'Cancelled. No more messages will go out.' };
  });
}
