import { describe, it, expect } from 'vitest';
import { normalizePhone, phoneVariants, placeholderCount, previewBody, renderParam, renderParams } from './variables';

const ctx = {
  name: 'priya sharma',
  cartValue: 1499.4,
  orderName: '#1042',
  orderTotal: 2198,
  items: ['Serum', 'Face wash', 'Toner', 'Cream'],
  storeName: 'Glow Co',
  cartUrl: 'https://glow.in/checkouts/abc123?key=9',
  discountCode: 'SAVE10-AB12CD',
};

describe('renderParam', () => {
  it('renders tokens and keeps literal text', () => {
    expect(renderParam('{{first_name}}', ctx).value).toBe('Priya');
    expect(renderParam('Hi {{first_name}}, your {{cart_value}} cart', ctx).value).toBe('Hi Priya, your ₹1,499 cart');
    expect(renderParam('{{order_name}} · {{order_total}}', ctx).value).toBe('#1042 · ₹2,198');
  });

  it('summarises long item lists', () => {
    expect(renderParam('{{items}}', ctx).value).toBe('Serum, Face wash, Toner +1 more');
  });

  it('gives a URL path for button suffixes', () => {
    expect(renderParam('{{cart_path}}', ctx).value).toBe('checkouts/abc123?key=9');
    expect(renderParam('{{cart_url}}', ctx).value).toBe(ctx.cartUrl);
  });

  it('falls back and reports missing tokens', () => {
    const r = renderParam('Hey {{first_name}}', {});
    expect(r.value).toBe('Hey there');
    expect(r.missing).toEqual(['first_name']);
  });

  it('collapses whitespace WhatsApp would reject', () => {
    expect(renderParam('a\n\nb\t c', {}).value).toBe('a b c');
  });

  it('never returns an empty variable', () => {
    expect(renderParams(['{{discount_code}}', 'x'], {}).values).toEqual(['-', 'x']);
  });
});

describe('placeholders', () => {
  it('counts the highest {{n}}', () => {
    expect(placeholderCount('Hi {{1}}, {{3}} and {{2}}')).toBe(3);
    expect(placeholderCount('No vars')).toBe(0);
  });
  it('previews a body', () => {
    expect(previewBody('Hi {{1}}, total {{2}} {{3}}', ['A', 'B'])).toBe('Hi A, total B {{3}}');
  });
});

describe('phones', () => {
  it('normalises Indian numbers', () => {
    expect(normalizePhone('+91 98765-43210')).toBe('919876543210');
    expect(normalizePhone('09876543210')).toBe('919876543210');
    expect(normalizePhone('9876543210')).toBe('919876543210');
    expect(normalizePhone('')).toBeUndefined();
  });
  it('lists lookup variants', () => {
    expect(phoneVariants('9876543210')).toEqual(expect.arrayContaining(['919876543210', '+919876543210', '9876543210']));
  });
});
