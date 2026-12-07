'use server';

import { randomBytes } from 'crypto';
import mongoose from 'mongoose';
import { revalidatePath } from 'next/cache';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { audit } from '@/lib/audit';
import { createShopifyDiscount } from '@/lib/offers/shopify';
import Customer from '@/models/Customer';

/** A single-use discount code for one customer, created in Shopify. */
export async function createPersonalDiscount(customerId: string, fd: FormData): Promise<ActionResult<{ code: string }>> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    if (!mongoose.isValidObjectId(customerId)) return { ok: false, error: 'Customer not found.' };
    const c = await Customer.findOne({ _id: customerId, workspaceId: ctx.ws }).select('name customerKey').lean();
    if (!c) return { ok: false, error: 'Customer not found.' };
    const kind = fd.get('kind') === 'fixed' ? 'fixed' : 'percent';
    const value = Number(fd.get('value'));
    const days = Math.max(1, Math.min(365, Math.trunc(Number(fd.get('days')) || 14)));
    if (!(value > 0) || (kind === 'percent' && value > 90) || value > 100000) return { ok: false, error: kind === 'percent' ? 'Use a percentage between 1 and 90.' : 'Enter a rupee amount above zero.' };
    const stem = (c.name ?? 'VIP').split(/\s+/)[0]!.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8) || 'VIP';
    const code = `${stem}-${randomBytes(3).toString('hex').toUpperCase()}`;
    try {
      const r = await createShopifyDiscount(ctx.workspaceId, {
        title: `Personal offer for ${c.name ?? 'a customer'}`, code, kind, value, usageLimit: 1, oncePerCustomer: true,
        endsAt: new Date(Date.now() + days * 86_400_000), purpose: 'winback',
      }, ctx.userId);
      await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'customer.discount_created', c.name ?? c.customerKey, `${r.code}: ${kind === 'percent' ? `${value}%` : `₹${value}`} for ${days} days`);
      revalidatePath(`/app/customers/${customerId}`);
      return { ok: true, message: `Code ${r.code} created in Shopify`, data: { code: r.code } };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Shopify did not create the code.' };
    }
  });
}
