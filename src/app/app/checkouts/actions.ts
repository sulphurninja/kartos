'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { updateSettings } from '@/lib/settings';
import { installPreset } from '@/lib/automation/presets';
import { audit } from '@/lib/audit';

/** Install (or open) the cart recovery journey, then take the merchant to it. */
export async function setupRecoveryJourney(): Promise<ActionResult> {
  let id = '';
  const r = await action(async () => {
    const ctx = await requireWorkspace('member');
    const res = await installPreset(ctx.workspaceId, 'cart_recovery', { userId: ctx.userId });
    id = res.id;
    if (res.created) await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'journey.installed', 'Cart recovery');
  });
  if (!r.ok) return r;
  redirect(`/app/journeys/${id}`);
}

const RecoverySchema = z.object({
  firstNudgeMinutes: z.coerce.number().int().min(5, 'Wait at least 5 minutes before the first nudge.').max(24 * 60, 'The first nudge must go out within 24 hours.'),
  maxDiscountPct: z.coerce.number().min(0).max(50, 'Keep recovery discounts at 50% or less.'),
});

export async function saveRecoverySettings(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const parsed = RecoverySchema.safeParse(Object.fromEntries(fd));
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the values.' };
    await updateSettings(ctx.workspaceId, 'recovery', parsed.data);
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'settings.recovery_updated', 'Cart recovery',
      `First nudge ${parsed.data.firstNudgeMinutes} min, max discount ${parsed.data.maxDiscountPct}%`);
    revalidatePath('/app/checkouts');
    return { ok: true, message: 'Recovery settings saved' };
  });
}
