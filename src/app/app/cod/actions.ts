'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { getSettings, updateSettings } from '@/lib/settings';
import { installPreset } from '@/lib/automation/presets';
import { applyCodReply } from '@/lib/cod/confirm';
import { normalisePincode } from '@/lib/commerce/normalize';
import { audit } from '@/lib/audit';

/** Manual confirm/cancel from the "Needs confirmation" queue. */
export async function answerCod(orderId: string, answer: 'confirm' | 'cancel'): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    if (answer !== 'confirm' && answer !== 'cancel') return { ok: false, error: 'Unknown answer.' };
    const r = await applyCodReply(ctx.workspaceId, { orderId, answer, channel: 'manual', actorUserId: ctx.userId });
    revalidatePath('/app/cod');
    if (!r.applied) return { ok: false, error: r.error ?? 'That order already has this answer.' };
    if (r.error) return { ok: false, error: `Saved as ${answer === 'confirm' ? 'confirmed' : 'cancelled'}, but: ${r.error}` };
    return { ok: true, message: answer === 'confirm' ? 'Confirmed and tagged in Shopify' : 'Cancelled in Shopify and restocked' };
  });
}

/** Add or remove a pincode from the COD blocklist. */
export async function setPincodeBlocked(pincode: string, block: boolean): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const pin = normalisePincode(pincode);
    if (!pin) return { ok: false, error: 'That is not a valid pincode.' };
    const { cod } = await getSettings(ctx.workspaceId);
    const set = new Set(cod.blockedPincodes ?? []);
    if (block) set.add(pin); else set.delete(pin);
    await updateSettings(ctx.workspaceId, 'cod', { blockedPincodes: [...set].sort() });
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, block ? 'cod.pincode_blocked' : 'cod.pincode_unblocked', pin);
    revalidatePath('/app/cod');
    return { ok: true, message: block ? `${pin} blocked. Export the list to GoKwik to enforce it at checkout.` : `${pin} unblocked` };
  });
}

export async function blockPincodes(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const raw = String(fd.get('pincodes') ?? '');
    const pins = [...new Set(raw.split(/[\s,;]+/).map((p) => normalisePincode(p)).filter((p): p is string => !!p && /^\d{6}$/.test(p)))];
    if (!pins.length) return { ok: false, error: 'Enter six-digit pincodes, separated by commas or new lines.' };
    const { cod } = await getSettings(ctx.workspaceId);
    const next = [...new Set([...(cod.blockedPincodes ?? []), ...pins])].sort();
    await updateSettings(ctx.workspaceId, 'cod', { blockedPincodes: next });
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'cod.pincode_blocked', `${pins.length} pincodes`, pins.slice(0, 20).join(', '));
    revalidatePath('/app/cod');
    return { ok: true, message: `${pins.length} ${pins.length === 1 ? 'pincode' : 'pincodes'} added to the blocklist` };
  });
}

const CodSchema = z.object({
  confirm: z.string().optional().transform((v) => v === 'on'),
  autoCancelUnconfirmed: z.string().optional().transform((v) => v === 'on'),
  autoCancelHours: z.coerce.number().int().min(0, 'Hours cannot be negative.').max(168, 'Pick at most 168 hours (7 days).'),
  highRiskScore: z.coerce.number().int().min(10, 'The high-risk score must be 10 or more.').max(100),
  rtoCost: z.coerce.number().min(0).max(5000, 'That RTO cost looks too high.'),
});

export async function saveCodSettings(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const parsed = CodSchema.safeParse(Object.fromEntries(fd));
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the values.' };
    await updateSettings(ctx.workspaceId, 'cod', parsed.data);
    const d = parsed.data;
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'settings.cod_updated', 'COD & RTO',
      `Confirm ${d.confirm ? 'on' : 'off'}, expire after ${d.autoCancelHours}h${d.autoCancelUnconfirmed ? ' and cancel' : ''}, high risk ≥ ${d.highRiskScore}, RTO ₹${d.rtoCost}`);
    revalidatePath('/app/cod');
    return { ok: true, message: 'COD settings saved' };
  });
}

/** Install (or open) the COD confirmation journey, then take the merchant to it. */
export async function setupCodJourney(): Promise<ActionResult> {
  let id = '';
  const r = await action(async () => {
    const ctx = await requireWorkspace('member');
    const res = await installPreset(ctx.workspaceId, 'cod_confirmation', { userId: ctx.userId });
    id = res.id;
    if (res.created) await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'journey.installed', 'COD confirmation');
  });
  if (!r.ok) return r;
  redirect(`/app/journeys/${id}`);
}
