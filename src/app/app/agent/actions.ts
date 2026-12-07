'use server';

import { revalidatePath } from 'next/cache';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { audit } from '@/lib/audit';
import { approveMove as approve, dismissMove as dismiss } from '@/lib/agent/execute';
import { listMoves } from '@/lib/agent/facts';
import { installPreset } from '@/lib/automation/presets';
import type { PresetKey } from '@/lib/agent/moves';
import { saveSegment } from '@/app/app/segments/actions';

const PRESETS: PresetKey[] = ['cart_recovery', 'cod_confirmation', 'review_request', 'second_order', 'winback', 'replenishment', 'welcome'];

export async function approveMove(moveId: string): Promise<ActionResult<{ href?: string }>> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const title = (await listMoves(ctx.workspaceId)).find((m) => m.id === moveId)?.title ?? moveId;
    const r = await approve(ctx.workspaceId, ctx.userId, moveId);
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'agent.move_approved', title, r.message);
    revalidatePath('/app', 'layout');
    return { ok: true, message: r.message, data: { href: r.href } };
  });
}

export async function dismissMove(moveId: string): Promise<ActionResult<{ href?: string }>> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    await dismiss(ctx.workspaceId, ctx.userId, moveId);
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'agent.move_dismissed', moveId);
    revalidatePath('/app', 'layout');
    return { ok: true, message: 'Dismissed for 30 days' };
  });
}

/** Chat proposals the user approved in the UI. Each is a real, audited write. */
export async function applyProposal(p: { kind: 'install_preset'; preset: string } | { kind: 'create_segment'; name: string; match: 'all' | 'any'; rules: unknown }): Promise<ActionResult<{ href?: string }>> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    if (p.kind === 'install_preset') {
      if (!PRESETS.includes(p.preset as PresetKey)) return { ok: false, error: 'Unknown journey preset.' };
      const r = await installPreset(ctx.workspaceId, p.preset as PresetKey, { userId: ctx.userId });
      await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'agent.proposal_applied', `Journey: ${p.preset}`);
      return { ok: true, message: r.created ? 'Journey created as a draft' : 'Journey already exists', data: { href: `/app/journeys/${r.id}` } };
    }
    const fd = new FormData();
    fd.set('name', String(p.name ?? '').slice(0, 80));
    fd.set('match', p.match === 'any' ? 'any' : 'all');
    fd.set('rules', JSON.stringify(Array.isArray(p.rules) ? p.rules : []));
    const r = await saveSegment(null, fd);
    if (!r.ok) return r;
    return { ok: true, message: 'Segment saved', data: { href: r.data?.id ? `/app/segments/${r.data.id}` : '/app/segments' } };
  });
}
