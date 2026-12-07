'use server';

import mongoose from 'mongoose';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { audit } from '@/lib/audit';
import { updateSettings } from '@/lib/settings';
import { adjustPoints, expireLoyaltyPoints, redeemPoints, whoFor } from '@/lib/loyalty/ledger';
import Customer from '@/models/Customer';

const Program = z.object({
  pointsPer100: z.coerce.number().min(0).max(1000),
  rupeePerPoint: z.coerce.number().min(0).max(1000),
  minRedeem: z.coerce.number().int().min(0).max(1_000_000),
  expiryDays: z.coerce.number().int().min(0).max(3650),
});

export async function saveProgram(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const parsed = Program.safeParse(Object.fromEntries(fd));
    if (!parsed.success) return { ok: false, error: 'Check the numbers: they must be zero or more.' };
    const enabled = fd.get('enabled') === 'on';
    await updateSettings(ctx.workspaceId, 'loyalty', { enabled, ...parsed.data });
    const d = parsed.data;
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'loyalty.settings_updated', enabled ? 'Program on' : 'Program off',
      `${d.pointsPer100} pts per ₹100 · ₹${d.rupeePerPoint}/pt · min ${d.minRedeem} · expiry ${d.expiryDays || 'never'} days`);
    revalidatePath('/app/loyalty');
    return { ok: true, message: 'Loyalty program saved' };
  });
}

export async function adjustCustomerPoints(customerId: string, fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const points = Math.trunc(Number(fd.get('points')));
    const note = String(fd.get('note') ?? '').trim();
    if (!note) return { ok: false, error: 'Add a short reason. It shows in the ledger.' };
    const who = await whoFor(ctx.workspaceId, customerId);
    const balance = await adjustPoints(ctx.workspaceId, who, points, note, { kind: 'user', userId: new mongoose.Types.ObjectId(ctx.userId), label: ctx.email });
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'loyalty.adjusted', who.name ?? who.customerKey, `${points > 0 ? '+' : ''}${points} points: ${note}`);
    revalidatePath(`/app/customers/${customerId}`);
    revalidatePath('/app/loyalty');
    return { ok: true, message: `Balance is now ${balance.toLocaleString('en-IN')} points` };
  });
}

export async function redeemForCustomer(customerId: string, fd: FormData): Promise<ActionResult<{ code: string }>> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const points = Math.trunc(Number(fd.get('points')));
    const who = await whoFor(ctx.workspaceId, customerId);
    const r = await redeemPoints(ctx.workspaceId, who, points, { kind: 'user', userId: new mongoose.Types.ObjectId(ctx.userId), label: ctx.email });
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'loyalty.redeemed', who.name ?? who.customerKey, `${points} points → ${r.code} (₹${r.rupees})`);
    revalidatePath(`/app/customers/${customerId}`);
    revalidatePath('/app/loyalty');
    return { ok: true, message: `Code ${r.code} worth ₹${r.rupees.toLocaleString('en-IN')} created. Share it with the customer.`, data: { code: r.code } };
  });
}

/** Adjust or redeem from the Loyalty page, finding the customer by phone or email. */
export async function pointsByLookup(fd: FormData): Promise<ActionResult<{ code?: string }>> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const q = String(fd.get('customer') ?? '').trim();
    if (!q) return { ok: false, error: 'Enter the customer’s phone or email.' };
    const digits = q.replace(/\D/g, '');
    const or: Record<string, unknown>[] = [{ email: q.toLowerCase() }];
    if (digits.length >= 10) or.push({ phone: { $regex: `${digits.slice(-10)}$` } });
    const matches = await Customer.find({ workspaceId: ctx.ws, $or: or }).select('_id').limit(2).lean();
    if (!matches.length) return { ok: false, error: 'No customer with that phone or email.' };
    if (matches.length > 1) return { ok: false, error: 'More than one customer matches. Open the customer page instead.' };
    const id = String(matches[0]!._id);
    return fd.get('mode') === 'redeem' ? redeemForCustomer(id, fd) : adjustCustomerPoints(id, fd);
  });
}

export async function runExpiryNow(): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const r = await expireLoyaltyPoints(ctx.workspaceId, 1000);
    revalidatePath('/app/loyalty');
    return { ok: true, message: `Expiry processed: ${r}` };
  });
}
