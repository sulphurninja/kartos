import { randomInt } from 'crypto';

/** No 0/O, 1/I/L: codes get read aloud and typed from WhatsApp messages. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Shopify accepts most characters; we keep codes to what shoppers can type. */
export const CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,39}$/;

export function normaliseCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

/**
 * A code that is practically unique per store: "COMEBACK-7KQ2MX".
 * ~887M combinations per prefix; createShopifyDiscount still checks.
 */
export function uniqueCode(prefix = 'KARTOS', length = 6): string {
  const p = normaliseCode(prefix).replace(/[^A-Z0-9]/g, '').slice(0, 20) || 'KARTOS';
  let s = '';
  for (let i = 0; i < length; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `${p}-${s}`;
}

export interface DiscountInput {
  title: string;
  code: string;
  kind: 'percent' | 'fixed' | 'free_shipping';
  value: number;
  minSubtotal?: number;
  usageLimit?: number;
  oncePerCustomer?: boolean;
  startsAt?: Date;
  endsAt?: Date;
  purpose?: 'recovery' | 'winback' | 'prepaid' | 'loyalty' | 'general';
}

/** Thrown for bad input or a missing store: the message is safe to show the merchant. */
export class OfferError extends Error {}

/** Validate and normalise. Exported for the create form and for tests. */
export function validateDiscount(input: DiscountInput): DiscountInput & { code: string } {
  const code = normaliseCode(input.code);
  if (!CODE_RE.test(code)) throw new OfferError('Codes are 3 to 40 letters, numbers, dashes or underscores.');
  const title = input.title?.trim() || code;
  if (input.kind === 'percent' && !(input.value > 0 && input.value <= 100)) throw new OfferError('A percentage discount must be between 1 and 100.');
  if (input.kind === 'fixed' && !(input.value > 0)) throw new OfferError('Enter the rupee amount to take off.');
  if (input.minSubtotal != null && !(input.minSubtotal >= 0)) throw new OfferError('Minimum order value cannot be negative.');
  if (input.usageLimit != null && !(Number.isInteger(input.usageLimit) && input.usageLimit > 0)) throw new OfferError('Usage limit must be a whole number above zero.');
  if (input.startsAt && input.endsAt && input.endsAt <= input.startsAt) throw new OfferError('The end date must be after the start date.');
  return { ...input, code, title: title.slice(0, 255), value: input.kind === 'free_shipping' ? 0 : Math.round(input.value * 100) / 100 };
}

/** Shopify input for a validated discount (shared by both create mutations). */
export function shopifyDiscountInput(d: ReturnType<typeof validateDiscount>, startsAt: Date) {
  const common = {
    title: d.title,
    code: d.code,
    startsAt: startsAt.toISOString(),
    endsAt: d.endsAt ? d.endsAt.toISOString() : null,
    context: { all: 'ALL' },
    appliesOncePerCustomer: !!d.oncePerCustomer,
    ...(d.usageLimit ? { usageLimit: d.usageLimit } : {}),
    ...(d.minSubtotal ? { minimumRequirement: { subtotal: { greaterThanOrEqualToSubtotal: d.minSubtotal.toFixed(2) } } } : {}),
  };
  if (d.kind === 'free_shipping') return { ...common, destination: { all: true } };
  return {
    ...common,
    customerGets: {
      items: { all: true },
      value: d.kind === 'percent'
        ? { percentage: d.value / 100 }
        : { discountAmount: { amount: d.value.toFixed(2), appliesOnEachItem: false } },
    },
  };
}
