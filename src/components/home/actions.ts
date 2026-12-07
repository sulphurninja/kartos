'use server';

import { revalidatePath } from 'next/cache';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { audit } from '@/lib/audit';
import Workspace from '@/models/Workspace';

/** Hide (or bring back) the Home setup checklist for the whole workspace. */
export async function setChecklistDismissed(dismissed: boolean): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    await Workspace.updateOne({ _id: ctx.ws }, dismissed ? { $set: { 'onboarding.dismissedAt': new Date() } } : { $unset: { 'onboarding.dismissedAt': 1 } });
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, dismissed ? 'onboarding.dismissed' : 'onboarding.restored');
    revalidatePath('/app');
    return { ok: true, message: dismissed ? 'Checklist hidden' : 'Checklist restored' };
  });
}
