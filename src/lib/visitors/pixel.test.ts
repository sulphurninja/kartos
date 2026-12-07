import { describe, it, expect } from 'vitest';
import { PixelBatch, WindowLimiter, customerKeyFrom, deviceFromUa, mapEvent, type PixelEvent } from './pixel';
import { buildPixelSnippet } from './snippet';

const NOW = new Date('2026-12-06T10:00:00Z');
const ev = (over: Partial<PixelEvent> = {}): PixelEvent => ({
  id: 'sh-1', name: 'page_viewed', ts: '2026-12-06T09:59:00Z', cid: 'client-abc', sid: 'sess1',
  url: 'https://www.brand.in/products/serum?utm_source=Facebook&utm_medium=paid&utm_campaign=Diwali%20Sale',
  ref: 'https://l.facebook.com/l.php?u=xyz', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148',
  ...over,
});

describe('PixelBatch', () => {
  it('validates a batch and rejects unknown events', () => {
    expect(PixelBatch.safeParse({ k: 'pixelkey123', e: [ev()] }).success).toBe(true);
    expect(PixelBatch.safeParse({ k: 'pixelkey123', e: [{ ...ev(), name: 'cart_viewed' }] }).success).toBe(false);
    expect(PixelBatch.safeParse({ k: 'pixelkey123', e: [] }).success).toBe(false);
    expect(PixelBatch.safeParse({ k: 'x', e: [ev()] }).success).toBe(false);
    expect(PixelBatch.safeParse({ k: 'pixelkey123', e: Array.from({ length: 51 }, () => ev()) }).success).toBe(false);
  });
  it('accepts numeric ids from Shopify', () => {
    const r = PixelBatch.safeParse({ k: 'pixelkey123', e: [{ ...ev({ name: 'product_viewed' }), product: { id: 123, variantId: 456, price: 599 } }] });
    expect(r.success && r.data.e[0]!.product?.id).toBe('123');
  });
});

describe('mapEvent', () => {
  it('maps type, utm, referrer, device and session', () => {
    const m = mapEvent(ev(), 'brand.myshopify.com', NOW);
    expect(m.type).toBe('page_view');
    expect(m.anonId).toBe('client-abc');
    expect(m.sessionId).toBe('sess1');
    expect(m.utm).toEqual({ source: 'facebook', medium: 'paid', campaign: 'Diwali Sale' });
    expect(m.source).toBe('facebook');
    expect(m.referrerHost).toBe('l.facebook.com');
    expect(m.referrer).toBe('https://l.facebook.com/l.php');
    expect(m.path).toBe('/products/serum');
    expect(m.device).toBe('mobile');
    expect(m.ts.toISOString()).toBe('2026-12-06T09:59:00.000Z');
  });
  it('drops self-referrals and falls back to direct', () => {
    const m = mapEvent(ev({ url: 'https://www.brand.in/cart', ref: 'https://brand.in/products/x' }), 'brand.myshopify.com', NOW);
    expect(m.referrerHost).toBeUndefined();
    expect(m.source).toBe('direct');
    expect(mapEvent(ev({ url: 'https://www.brand.in/', ref: 'https://www.google.com/' }), 'x', NOW).source).toBe('google.com');
  });
  it('maps product, checkout and contact events without storing contact details', () => {
    const p = mapEvent(ev({ name: 'product_added_to_cart', product: { id: 'gid://shopify/Product/9', variantId: '77', title: 'Serum', price: 599 }, qty: 2 }), 's', NOW);
    expect(p.type).toBe('add_to_cart');
    expect(p.props).toMatchObject({ productId: '9', variantId: '77', title: 'Serum', price: 599, qty: 2 });
    const c = mapEvent(ev({ name: 'checkout_contact_info_submitted', checkout: { email: 'A@B.com', phone: '98765 43210', total: 1299 } }), 's', NOW);
    expect(c.type).toBe('checkout_step');
    expect(c.customerKey).toBe('ph:+919876543210');
    expect(JSON.stringify(c.props)).not.toContain('a@b.com');
    expect(JSON.stringify(c.props)).not.toContain('98765');
    const o = mapEvent(ev({ name: 'checkout_completed', checkout: { orderId: 'gid://shopify/OrderIdentity/55', customerId: 'gid://shopify/Customer/42', total: 1299 } }), 's', NOW);
    expect(o.type).toBe('order_placed');
    expect(o.customerKey).toBe('sc:42');
    expect(o.props).toMatchObject({ orderId: '55', total: 1299 });
  });
  it('clamps bad clocks and builds a day session when sid is missing', () => {
    const m = mapEvent(ev({ ts: '2030-01-01T00:00:00Z', sid: undefined }), 's', NOW);
    expect(m.ts).toEqual(NOW);
    expect(m.sessionId).toBe('client-abc:2026-12-06');
    expect(mapEvent(ev({ ts: 'garbage' }), 's', NOW).ts).toEqual(NOW);
  });
});

describe('customerKeyFrom', () => {
  it('prefers Shopify id, then phone, then email', () => {
    expect(customerKeyFrom({ customerId: '42', phone: '9876543210', email: 'a@b.com' })).toBe('sc:42');
    expect(customerKeyFrom({ phone: '9876543210', email: 'a@b.com' })).toBe('ph:+919876543210');
    expect(customerKeyFrom({ email: ' A@B.com ' })).toBe('em:a@b.com');
    expect(customerKeyFrom({ email: 'nope' })).toBeUndefined();
    expect(customerKeyFrom(undefined)).toBeUndefined();
  });
});

describe('deviceFromUa', () => {
  it('splits mobile, tablet and desktop', () => {
    expect(deviceFromUa('Mozilla/5.0 (Linux; Android 14; SM-S918B) Mobile Safari/537.36')).toBe('mobile');
    expect(deviceFromUa('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)')).toBe('tablet');
    expect(deviceFromUa('Mozilla/5.0 (Linux; Android 13; SM-X700) Safari/537.36')).toBe('tablet');
    expect(deviceFromUa('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120')).toBe('desktop');
    expect(deviceFromUa(undefined)).toBeUndefined();
  });
});

describe('WindowLimiter', () => {
  it('allows up to the limit per window', () => {
    const l = new WindowLimiter(5, 1000);
    expect(l.take('a', 3, 0)).toBe(true);
    expect(l.take('a', 3, 10)).toBe(false);
    expect(l.take('a', 2, 20)).toBe(true);
    expect(l.take('b', 5, 20)).toBe(true);
    expect(l.take('a', 5, 1001)).toBe(true);
  });
});

describe('buildPixelSnippet', () => {
  it('embeds the endpoint and key and subscribes to the funnel events', () => {
    const s = buildPixelSnippet('https://app.example.com/api/collect', 'key_"123');
    expect(s).toContain('const KARTOS_ENDPOINT = "https://app.example.com/api/collect";');
    expect(s).toContain('const KARTOS_KEY = "key_\\"123";');
    for (const e of ['page_viewed', 'product_viewed', 'product_added_to_cart', 'search_submitted', 'checkout_started', 'checkout_contact_info_submitted', 'checkout_completed']) {
      expect(s).toContain(`analytics.subscribe('${e}'`);
    }
    expect(s).toContain('keepalive: true');
    expect(s).toContain('browser.sendBeacon');
  });
});
