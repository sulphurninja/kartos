'use server';

import { BRAND } from '@/lib/brand';
import mongoose from 'mongoose';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { audit } from '@/lib/audit';
import { updateSettings } from '@/lib/settings';
import Invite from '@/models/Invite';
import User from '@/models/User';
import Workspace from '@/models/Workspace';
import { AUTONOMY_AREAS } from '@/components/settings/areas';

const who = (ctx: { userId: string; email: string }) => ({ kind: 'user' as const, userId: ctx.userId, label: ctx.email });
const TIMEZONES = new Set(Intl.supportedValuesOf('timeZone'));

/* ── Workspace ─────────────────────────────────────────────── */

export async function saveWorkspace(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const name = String(fd.get('name') ?? '').trim().slice(0, 80);
    const timezone = String(fd.get('timezone') ?? '');
    const currency = String(fd.get('currency') ?? 'INR').toUpperCase();
    if (!name) return { ok: false, error: 'The workspace needs a name.' };
    if (!TIMEZONES.has(timezone) && timezone !== 'UTC') return { ok: false, error: 'Pick a timezone from the list.' };
    if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: 'Currency must be a 3-letter code like INR.' };
    await Workspace.updateOne({ _id: ctx.ws }, { $set: { name, 'settings.timezone': timezone, 'settings.currency': currency } });
    await audit(ctx.workspaceId, who(ctx), 'workspace.updated', name, `${timezone} · ${currency}`);
    revalidatePath('/app', 'layout');
    return { ok: true, message: 'Workspace saved' };
  });
}

/* ── Team ──────────────────────────────────────────────────── */

const RANK = { viewer: 0, member: 1, admin: 2, owner: 3 } as const;
type Role = keyof typeof RANK;
const asRole = (v: unknown): Role | null => (typeof v === 'string' && v in RANK ? (v as Role) : null);

export async function inviteMember(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const email = String(fd.get('email') ?? '').trim().toLowerCase();
    const role = asRole(fd.get('role'));
    if (!z.email().safeParse(email).success) return { ok: false, error: 'Enter a valid email address.' };
    if (!role || role === 'owner') return { ok: false, error: 'Pick admin, member or viewer.' };
    if (role === 'admin' && ctx.role !== 'owner' && ctx.role !== 'admin') return { ok: false, error: 'Only admins can invite admins.' };
    const existing = await User.findOne({ email }).select('workspaceId').lean();
    if (existing) {
      return { ok: false, error: String(existing.workspaceId) === ctx.workspaceId ? 'That person is already on the team.' : `That email already uses ${BRAND.name} in another workspace, so it can’t join this one.` };
    }
    await Invite.updateOne(
      { workspaceId: ctx.ws, email },
      { $set: { role, invitedBy: new mongoose.Types.ObjectId(ctx.userId), expiresAt: new Date(Date.now() + 14 * 86_400_000) }, $unset: { acceptedAt: 1 } },
      { upsert: true },
    );
    await audit(ctx.workspaceId, who(ctx), 'team.invited', email, role);
    revalidatePath('/app/settings/team');
    return { ok: true, message: `Invited ${email}. They join when they sign in with that email.` };
  });
}

export async function revokeInvite(id: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    if (!mongoose.isValidObjectId(id)) return { ok: false, error: 'Invite not found.' };
    const inv = await Invite.findOneAndDelete({ _id: id, workspaceId: ctx.ws, acceptedAt: null }).lean();
    if (!inv) return { ok: false, error: 'Invite not found.' };
    await audit(ctx.workspaceId, who(ctx), 'team.invite_revoked', inv.email);
    revalidatePath('/app/settings/team');
    return { ok: true, message: 'Invite revoked' };
  });
}

async function ownerCount(ws: mongoose.Types.ObjectId) {
  return User.countDocuments({ workspaceId: ws, role: 'owner' });
}

export async function changeRole(userId: string, fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const role = asRole(fd.get('role'));
    if (!role) return { ok: false, error: 'Unknown role.' };
    if (!mongoose.isValidObjectId(userId)) return { ok: false, error: 'Member not found.' };
    const u = await User.findOne({ _id: userId, workspaceId: ctx.ws }).select('email role').lean();
    if (!u) return { ok: false, error: 'Member not found.' };
    if (u.role === role) return { ok: true, message: 'No change' };
    // Only owners can create owners or change an owner.
    if ((role === 'owner' || u.role === 'owner') && ctx.role !== 'owner') return { ok: false, error: 'Only an owner can change owner access.' };
    if (u.role === 'owner' && (await ownerCount(ctx.ws)) <= 1) return { ok: false, error: 'The workspace needs at least one owner. Make someone else owner first.' };
    await User.updateOne({ _id: u._id }, { $set: { role } });
    await audit(ctx.workspaceId, who(ctx), 'team.role_changed', u.email, `${u.role} → ${role}`);
    revalidatePath('/app/settings/team');
    return { ok: true, message: `${u.email} is now ${role}. It applies at their next sign-in.` };
  });
}

export async function removeMember(userId: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    if (!mongoose.isValidObjectId(userId)) return { ok: false, error: 'Member not found.' };
    const u = await User.findOne({ _id: userId, workspaceId: ctx.ws }).select('email role').lean();
    if (!u) return { ok: false, error: 'Member not found.' };
    if (u.role === 'owner' && ctx.role !== 'owner') return { ok: false, error: 'Only an owner can remove an owner.' };
    if (u.role === 'owner' && (await ownerCount(ctx.ws)) <= 1) return { ok: false, error: 'You can’t remove the last owner.' };
    if (String(u._id) === ctx.userId && (await User.countDocuments({ workspaceId: ctx.ws })) <= 1) return { ok: false, error: 'You are the only member.' };
    await User.deleteOne({ _id: u._id, workspaceId: ctx.ws });
    await Invite.deleteMany({ workspaceId: ctx.ws, email: u.email });
    await audit(ctx.workspaceId, who(ctx), 'team.removed', u.email, u.role);
    revalidatePath('/app/settings/team');
    return { ok: true, message: `${u.email} removed` };
  });
}

/* ── Rules ─────────────────────────────────────────────────── */

const hour = z.coerce.number().int().min(0).max(23);

export async function saveMessagingRules(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const p = z.object({ start: hour, end: hour, frequencyCap: z.coerce.number().int().min(0).max(50) }).safeParse(Object.fromEntries(fd));
    if (!p.success) return { ok: false, error: 'Hours are 0–23 and the cap is 0–50.' };
    await updateSettings(ctx.workspaceId, 'quietHours', { start: p.data.start, end: p.data.end });
    await Workspace.updateOne({ _id: ctx.ws }, { $set: { 'settings.frequencyCap': p.data.frequencyCap } });
    await audit(ctx.workspaceId, who(ctx), 'settings.messaging_updated', undefined, `Quiet ${p.data.start}:00–${p.data.end}:00 · cap ${p.data.frequencyCap}/7 days`);
    revalidatePath('/app/settings/rules');
    return { ok: true, message: 'Messaging rules saved' };
  });
}

export async function saveAgentRules(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const autonomy: Record<string, 0 | 1 | 2> = {};
    for (const { id: a } of AUTONOMY_AREAS) {
      const v = Number(fd.get(`autonomy.${a}`));
      autonomy[a] = (v === 2 ? 2 : v === 1 ? 1 : 0);
    }
    const p = z.object({ monthlyDiscountBudget: z.coerce.number().min(0).max(1e9), minMarginPct: z.coerce.number().min(0).max(95) }).safeParse(Object.fromEntries(fd));
    if (!p.success) return { ok: false, error: 'Budget must be zero or more and margin 0–95%.' };
    await updateSettings(ctx.workspaceId, 'agent', { autonomy, ...p.data });
    await audit(ctx.workspaceId, who(ctx), 'settings.agent_updated', undefined, `${Object.entries(autonomy).map(([k, v]) => `${k}=${v}`).join(' ')} · budget ₹${p.data.monthlyDiscountBudget} · margin ${p.data.minMarginPct}%`);
    revalidatePath('/app/settings/rules');
    return { ok: true, message: 'Agent rules saved' };
  });
}

export async function saveBrand(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const t = (k: string) => String(fd.get(k) ?? '').trim().slice(0, 600) || undefined;
    await updateSettings(ctx.workspaceId, 'brand', { voice: t('voice'), audience: t('audience'), usp: t('usp') });
    await audit(ctx.workspaceId, who(ctx), 'settings.brand_updated');
    revalidatePath('/app/settings/rules');
    return { ok: true, message: 'Brand voice saved' };
  });
}
