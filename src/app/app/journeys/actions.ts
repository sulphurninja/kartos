'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import mongoose from 'mongoose';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { audit } from '@/lib/audit';
import { installPreset } from '@/lib/automation/presets';
import { PRESET_BY_KEY, TRIGGER_INFO, type PresetKey } from '@/lib/automation/catalog';
import { activationErrors } from '@/lib/automation/logic';
import { loadTemplates } from '@/lib/automation/templates';
import { firstIssue, journeySchema, stepSchema } from '@/lib/automation/schema';
import { buildContext, sampleSubject } from '@/lib/automation/engine';
import { sendWhatsApp } from '@/lib/messaging/send';
import { normalizePhone, renderParam, renderParams } from '@/lib/messaging/variables';
import Automation, { TRIGGERS, type Step, type TriggerType } from '@/models/Automation';
import AutomationRun from '@/models/AutomationRun';

const actor = (ctx: { userId: string; email: string }) => ({ kind: 'user' as const, userId: ctx.userId, label: ctx.email });

function oidOrThrow(id: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) throw new Error('Journey not found.');
  return new mongoose.Types.ObjectId(id);
}

async function findOwn(ws: mongoose.Types.ObjectId, id: string) {
  const a = await Automation.findOne({ _id: oidOrThrow(id), workspaceId: ws });
  if (!a) throw new Error('Journey not found.');
  return a;
}

/** Why this journey can't be switched on, or [] when it can. */
async function readiness(workspaceId: string, a: { trigger: { type: TriggerType; config?: Record<string, unknown> }; steps: Step[] }): Promise<string[]> {
  const t = await loadTemplates(workspaceId);
  if (!t.connected) return ['Connect Zaptick in Integrations before switching journeys on.'];
  if (!t.templates) return [`Could not load your Zaptick templates: ${t.error}`];
  return activationErrors(a, t.templates);
}

export async function installPresetAction(key: string): Promise<ActionResult> {
  let id: string;
  try {
    const ctx = await requireWorkspace('member');
    if (!(key in PRESET_BY_KEY)) return { ok: false, error: 'Unknown journey template.' };
    const res = await installPreset(ctx.workspaceId, key as PresetKey, { userId: ctx.userId });
    id = res.id;
    if (res.created) await audit(ctx.workspaceId, actor(ctx), 'journey.installed', PRESET_BY_KEY[key as PresetKey].title);
    revalidatePath('/app/journeys');
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not add the journey.' };
  }
  redirect(`/app/journeys/${id}`);
}

export async function createJourney(fd: FormData): Promise<ActionResult> {
  let id: string;
  try {
    const ctx = await requireWorkspace('member');
    const name = String(fd.get('name') ?? '').trim();
    const trigger = String(fd.get('trigger') ?? '') as TriggerType;
    if (!name) return { ok: false, error: 'Name the journey.' };
    if (!(TRIGGERS as readonly string[]).includes(trigger)) return { ok: false, error: 'Choose what starts the journey.' };
    const config: Record<string, unknown> = trigger === 'days_since_order' ? { days: 30 } : trigger === 'tier_entered' ? { tier: 'at_risk' } : {};
    const doc = await Automation.create({
      workspaceId: ctx.ws, name, trigger: { type: trigger, config }, status: 'draft',
      steps: [{ id: `msg-${Date.now().toString(36)}`, kind: 'message', channel: 'whatsapp', template: '', language: 'en', params: [] }],
      exitOnOrder: trigger === 'checkout_abandoned' || trigger === 'tier_entered' || trigger === 'days_since_order',
      holdout: 0, createdBy: new mongoose.Types.ObjectId(ctx.userId),
    });
    id = String(doc._id);
    await audit(ctx.workspaceId, actor(ctx), 'journey.created', name, TRIGGER_INFO[trigger].label);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not create the journey.' };
  }
  redirect(`/app/journeys/${id}`);
}

export async function setJourneyActive(id: string, on: boolean): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const a = await findOwn(ctx.ws, id);
    if (on) {
      const errs = await readiness(ctx.workspaceId, { trigger: a.trigger, steps: a.steps });
      if (errs.length) return { ok: false, error: errs.slice(0, 3).join(' ') + (errs.length > 3 ? ` (+${errs.length - 3} more)` : '') };
      a.status = 'active';
      a.activatedAt = new Date();
    } else {
      a.status = 'paused';
    }
    await a.save();
    await audit(ctx.workspaceId, actor(ctx), on ? 'journey.activated' : 'journey.paused', a.name);
    revalidatePath('/app/journeys');
    revalidatePath(`/app/journeys/${id}`);
    return { ok: true, message: on ? `${a.name} is live` : `${a.name} paused. Shoppers in it wait where they are.` };
  });
}

export async function saveJourney(id: string, input: unknown): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const parsed = journeySchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    const v = parsed.data;
    const ids = new Set<string>();
    for (const s of v.steps) {
      if (ids.has(s.id)) return { ok: false, error: 'Two steps share an id. Reload and try again.' };
      ids.add(s.id);
    }
    const a = await findOwn(ctx.ws, id);
    const steps = v.steps.map((s) => (s.kind === 'message'
      ? { ...s, buttonUrl: s.buttonUrl || undefined, discountCode: s.discountCode || undefined, language: s.language || undefined }
      : s)) as Step[];
    if (a.status === 'active') {
      const errs = await readiness(ctx.workspaceId, { trigger: v.trigger, steps });
      if (errs.length) return { ok: false, error: `This journey is live, so it must stay valid: ${errs[0]}` };
    }
    a.name = v.name;
    a.trigger = { type: v.trigger.type, config: v.trigger.config };
    a.markModified('trigger');
    a.steps = steps;
    a.markModified('steps');
    a.exitOnOrder = v.exitOnOrder;
    a.holdout = v.holdout;
    await a.save();
    await audit(ctx.workspaceId, actor(ctx), 'journey.saved', a.name);
    revalidatePath('/app/journeys');
    revalidatePath(`/app/journeys/${id}`);
    return { ok: true, message: 'Journey saved' };
  });
}

export async function deleteJourney(id: string): Promise<ActionResult> {
  let ok = false;
  try {
    const ctx = await requireWorkspace('member');
    const a = await findOwn(ctx.ws, id);
    await AutomationRun.updateMany(
      { automationId: a._id, status: { $in: ['waiting', 'running'] } },
      { $set: { status: 'exited', exitReason: 'Journey deleted', lockedUntil: null }, $push: { log: { at: new Date(), event: 'exited', detail: 'Journey deleted' } } },
    );
    await a.deleteOne();
    await audit(ctx.workspaceId, actor(ctx), 'journey.deleted', a.name);
    revalidatePath('/app/journeys');
    ok = true;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not delete the journey.' };
  }
  if (ok) redirect('/app/journeys');
  return { ok: true };
}

/**
 * Send one message step (as currently edited, saved or not) to a phone,
 * filled from a real recent cart or order. Auto discounts are not minted
 * for tests; the code shows as TEST-CODE.
 */
export async function sendTestMessage(id: string, stepInput: unknown, phoneRaw: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const a = await findOwn(ctx.ws, id);
    const parsed = stepSchema.safeParse(stepInput);
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    const step = parsed.data;
    if (step.kind !== 'message') return { ok: false, error: 'Only message steps can be tested.' };
    if (!step.template) return { ok: false, error: 'Choose a template first.' };
    const phone = normalizePhone(phoneRaw);
    if (!phone) return { ok: false, error: 'Enter a valid WhatsApp number.' };

    const sample = await sampleSubject(ctx.workspaceId, TRIGGER_INFO[a.trigger.type].subject);
    const mc = sample ? await buildContext(ctx.workspaceId, { subject: sample.subject }) : {};
    if (step.discountCode) mc.discountCode = step.discountCode.startsWith('auto:') ? 'TEST-CODE' : step.discountCode;
    const { values } = renderParams(step.params, mc);
    const button = step.buttonUrl ? renderParam(step.buttonUrl, mc).value : undefined;
    if (step.buttonUrl && !button) return { ok: false, error: 'The button link is empty for this sample. Pick another link token.' };

    const r = await sendWhatsApp({
      workspaceId: ctx.workspaceId, phone, template: step.template, language: step.language, variables: values,
      buttonUrlSuffix: button, source: { kind: 'test', id: a._id, stepId: step.id }, kind: 'transactional',
    });
    if (r.status === 'sent') return { ok: true, message: sample ? `Test sent, filled from the ${sample.label}` : 'Test sent with fallback values (no carts or orders yet)' };
    return { ok: false, error: r.status === 'failed' ? `Zaptick: ${r.error}` : r.reason };
  });
}
