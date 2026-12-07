'use server';

import { revalidatePath } from 'next/cache';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { syncAdAccount } from '@/lib/ads/meta';
import { audit } from '@/lib/audit';

/** "Sync now": pull the latest Meta insights for this workspace. */
export async function syncNow(): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const r = await syncAdAccount(ctx.workspaceId);
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'ads.synced', 'Meta Ads', `${r.rows} rows, ${r.from} to ${r.to}`);
    revalidatePath('/app/ads');
    return { ok: true, message: r.rows ? `Synced ${r.rows.toLocaleString('en-IN')} ad-days from Meta` : 'Synced. Meta returned no ad activity for these days.' };
  });
}
