import { describe, it, expect } from 'vitest';
import { CODE_RE, OfferError, shopifyDiscountInput, uniqueCode, validateDiscount } from './code';

describe('uniqueCode', () => {
  it('builds PREFIX-XXXXXX from an unambiguous alphabet', () => {
    const c = uniqueCode('come back!');
    expect(c).toMatch(/^COMEBACK-[A-HJKMNP-Z2-9]{6}$/);
    expect(CODE_RE.test(c)).toBe(true);
  });
  it('defaults the prefix and varies', () => {
    expect(uniqueCode('')).toMatch(/^KARTOS-/);
    const many = new Set(Array.from({ length: 200 }, () => uniqueCode('X')));
    expect(many.size).toBe(200);
  });
});

describe('validateDiscount', () => {
  it('normalises code and title', () => {
    const d = validateDiscount({ title: '  ', code: ' save 10 ', kind: 'percent', value: 10 });
    expect(d.code).toBe('SAVE10');
    expect(d.title).toBe('SAVE10');
  });
  it('rejects bad values', () => {
    expect(() => validateDiscount({ title: 't', code: 'A', kind: 'percent', value: 10 })).toThrow(OfferError);
    expect(() => validateDiscount({ title: 't', code: 'SAVE', kind: 'percent', value: 120 })).toThrow(/between 1 and 100/);
    expect(() => validateDiscount({ title: 't', code: 'SAVE', kind: 'fixed', value: 0 })).toThrow(/rupee/);
    expect(() => validateDiscount({ title: 't', code: 'SAVE', kind: 'fixed', value: 100, usageLimit: 1.5 })).toThrow(/whole number/);
    expect(() => validateDiscount({ title: 't', code: 'SAVE', kind: 'fixed', value: 100, startsAt: new Date(2), endsAt: new Date(1) })).toThrow(/end date/);
  });
  it('zeroes the value for free shipping', () => {
    expect(validateDiscount({ title: 't', code: 'SHIP', kind: 'free_shipping', value: 99 }).value).toBe(0);
  });
});

describe('shopifyDiscountInput', () => {
  const at = new Date('2026-12-01T00:00:00Z');
  it('maps percent with minimums and limits', () => {
    const i = shopifyDiscountInput(validateDiscount({ title: 'T', code: 'P10', kind: 'percent', value: 10, minSubtotal: 999, usageLimit: 50, oncePerCustomer: true }), at) as Record<string, any>;
    expect(i.customerGets).toEqual({ items: { all: true }, value: { percentage: 0.1 } });
    expect(i.minimumRequirement).toEqual({ subtotal: { greaterThanOrEqualToSubtotal: '999.00' } });
    expect(i.usageLimit).toBe(50);
    expect(i.appliesOncePerCustomer).toBe(true);
    expect(i.context).toEqual({ all: 'ALL' });
    expect(i.startsAt).toBe('2026-12-01T00:00:00.000Z');
    expect(i.endsAt).toBeNull();
  });
  it('maps fixed amounts and free shipping', () => {
    const f = shopifyDiscountInput(validateDiscount({ title: 'T', code: 'F100', kind: 'fixed', value: 100 }), at) as Record<string, any>;
    expect(f.customerGets.value).toEqual({ discountAmount: { amount: '100.00', appliesOnEachItem: false } });
    expect(f.minimumRequirement).toBeUndefined();
    const s = shopifyDiscountInput(validateDiscount({ title: 'T', code: 'SHIP', kind: 'free_shipping', value: 0 }), at) as Record<string, any>;
    expect(s.destination).toEqual({ all: true });
    expect(s.customerGets).toBeUndefined();
  });
});
