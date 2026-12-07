'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { createShopifyDiscount, deactivateShopifyDiscount, uniqueCode } from '@/lib/offers/shopify';
import { audit } from '@/lib/audit';

const opt = (schema: z.ZodTypeAny) => z.preprocess((v) => (v === '' || v == null ? undefined : v), schema.optional());

const OfferSchema = z.object({
  title: z.string().trim().max(255).default(''),
  code: z.string().trim().max(40).default(''),
  kind: z.enum(['percent', 'fixed', 'free_shipping']),
  value: opt(z.coerce.number().min(0)),
  minSubtotal: opt(z.coerce.number().min(0, 'Minimum order value cannot be negative.')),
  usageLimit: opt(z.coerce.number().int('Usage limit must be a whole number.').positive('Usage limit must be above zero.')),
  oncePerCustomer: z.string().optional().transform((v) => v === 'on'),
  startsAt: opt(z.string()),
  endsAt: opt(z.string()),
  purpose: z.enum(['recovery', 'winback', 'prepaid', 'loyalty', 'general']).default('general'),
});

/** Dates from <input type="date"> are local (IST) days: start at 00:00, end at 23:59:59. */
const istDate = (d: unknown, end: boolean): Date | undefined => {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return undefined;
  const dt = new Date(`${d}T${end ? '23:59:59' : '00:00:00'}+05:30`);
  return Number.isNaN(dt.getTime()) ? undefined : dt;
};

export async function createOffer(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const parsed = OfferSchema.safeParse(Object.fromEntries(fd));
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the offer details.' };
    const d = parsed.data;
    const code = d.code || uniqueCode(d.purpose === 'general' ? 'KARTOS' : d.purpose);
    const startsAt = istDate(d.startsAt, false);
    const endsAt = istDate(d.endsAt, true);
    const { code: saved } = await createShopifyDiscount(ctx.workspaceId, {
      title: d.title || code,
      code,
      kind: d.kind,
      value: (d.value as number | undefined) ?? 0,
      minSubtotal: d.minSubtotal as number | undefined,
      usageLimit: d.usageLimit as number | undefined,
      oncePerCustomer: d.oncePerCustomer,
      startsAt,
      endsAt,
      purpose: d.purpose,
    }, ctx.userId);
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'offer.created', saved,
      d.kind === 'free_shipping' ? 'Free shipping' : d.kind === 'percent' ? `${d.value}% off` : `₹${d.value} off`);
    revalidatePath('/app/offers');
    return { ok: true, message: `${saved} is live in Shopify` };
  });
}

export async function deactivateOffer(offerId: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const { code } = await deactivateShopifyDiscount(ctx.workspaceId, offerId);
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'offer.deactivated', code);
    revalidatePath('/app/offers');
    return { ok: true, message: `${code} turned off in Shopify` };
  });
}
