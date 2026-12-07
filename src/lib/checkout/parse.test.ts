import { describe, it, expect } from 'vitest';
import { capRaw, parseGokwikBody, parseGokwikCart, parseGokwikCarts, parseRiskFlag, parseShopifyCheckout, stepFromStage } from './parse';

describe('parseGokwikCart', () => {
  it('reads the flat shape (request_id, abc_link, phone, line_items, risk flag, utm)', () => {
    const c = parseGokwikCart({
      request_id: 'REQ-123',
      abc_link: 'https://pdp.gokwik.co/abc/REQ-123',
      phone: '98765 43210',
      first_name: 'Priya',
      email: 'Priya@Example.com',
      total_price: '1,499.00',
      line_items: [
        { title: 'Kurta', quantity: 2, price: '599.50', variant_id: 'gid://shopify/ProductVariant/111', product_id: 222, image: 'https://cdn/x.jpg' },
        { name: 'Dupatta', qty: '1', price: 300 },
      ],
      drop_stage: 'payment_initiated',
      rto_risk_flag: 'High',
      utm_source: 'facebook', utm_medium: 'paid', utm_campaign: 'diwali',
      merchant_id: 'M1',
    });
    expect(c).not.toBeNull();
    expect(c!.externalId).toBe('REQ-123');
    expect(c!.recoveryUrl).toBe('https://pdp.gokwik.co/abc/REQ-123');
    expect(c!.phone).toBe('+919876543210');
    expect(c!.email).toBe('priya@example.com');
    expect(c!.name).toBe('Priya');
    expect(c!.total).toBe(1499);
    expect(c!.items).toHaveLength(2);
    expect(c!.items[0]).toMatchObject({ title: 'Kurta', qty: 2, price: 599.5, variantId: '111', productId: '222', image: 'https://cdn/x.jpg' });
    expect(c!.items[1]).toMatchObject({ title: 'Dupatta', qty: 1, price: 300 });
    expect(c!.step).toBe('payment');
    expect(c!.dropStage).toBe('payment_initiated');
    expect(c!.providerRisk).toBe('high');
    expect(c!.utm).toEqual({ source: 'facebook', medium: 'paid', campaign: 'diwali' });
    expect(c!.merchantId).toBe('M1');
    expect(c!.customerKey).toBe('ph:+919876543210');
  });

  it('reads the nested customer shape wrapped in data, with alternate names', () => {
    const c = parseGokwikCart({
      data: {
        requestId: 'abc-9',
        abc_url: 'https://x.gokwik.co/r/abc-9',
        customer: { phone: 919812345678, first_name: 'Rahul', last_name: 'K', email: 'r@k.in' },
        cart_value: 2400,
        items: [{ product_title: 'Shoes', quantity: 1, final_price: 2400, image_url: 'https://i' }],
        dropStage: 'Address Added',
        'Risk Flag': 'Medium Risk',
      },
    });
    expect(c!.externalId).toBe('abc-9');
    expect(c!.phone).toBe('+919812345678');
    expect(c!.name).toBe('Rahul K');
    expect(c!.total).toBe(2400);
    expect(c!.items[0]).toMatchObject({ title: 'Shoes', price: 2400, image: 'https://i' });
    expect(c!.step).toBe('address');
    expect(c!.providerRisk).toBe('medium');
  });

  it('falls back to item totals and reads mobile/amount/checkout_url', () => {
    const c = parseGokwikCart({ mobile: '+91-99999-88888', checkout_url: 'https://c', amount: undefined, products: [{ title: 'A', quantity: 3, line_price: 300 }], risk_flag: 'Control' });
    expect(c!.phone).toBe('+919999988888');
    expect(c!.recoveryUrl).toBe('https://c');
    expect(c!.items[0]).toMatchObject({ qty: 3, price: 100 });
    expect(c!.total).toBe(300);
    expect(c!.providerRisk).toBe('control');
    expect(c!.step).toBe('cart');
  });

  it('returns null when the shopper cannot be reached and there is no link', () => {
    expect(parseGokwikCart({ request_id: 'x', total_price: 100 })).toBeNull();
    expect(parseGokwikCart(null)).toBeNull();
    expect(parseGokwikCart('nope')).toBeNull();
  });
});

describe('parseGokwikCarts', () => {
  it('unwraps carts and data arrays', () => {
    expect(parseGokwikCarts({ carts: [{ phone: '9876543210', request_id: '1' }, { phone: '9876543211', request_id: '2' }] })).toHaveLength(2);
    expect(parseGokwikCarts({ data: [{ phone: '9876543210', request_id: '1' }] })).toHaveLength(1);
    expect(parseGokwikCarts([{ phone: '9876543210' }, { junk: true }])).toHaveLength(1);
  });
  it('accepts a single cart, a data-wrapped cart and a JSON string', () => {
    expect(parseGokwikCarts({ phone: '9876543210', request_id: '1' })[0]!.externalId).toBe('1');
    expect(parseGokwikCarts({ event: 'abandoned_cart', data: { phone: '9876543210', request_id: '7' } })[0]!.externalId).toBe('7');
    expect(parseGokwikCarts(JSON.stringify({ phone: '9876543210' }))).toHaveLength(1);
    expect(parseGokwikCarts('not json')).toEqual([]);
  });
});

/**
 * Key shapes of live GoKwik abandoned-cart webhooks, as read by integrations
 * running on production stores. Values here are synthetic; key names, value
 * types and envelopes are what matter.
 */
const LIVE_FLAT = {
  request_id: 'REQ-1', abc_url: 'https://shop.example?mrid=abc', checkout_url: 'https://shop.example/checkout/x',
  created_at: '2026-09-09T07:23:34Z', drop_stage: 'Payment Page', drop_off_reasons: null, rto_risk_flag: 'High Risk',
  mkt_source: 'facebook', mkt_campaign: '1202512', mkt_medium: 'paid', orig_referrer: 'http://m.facebook.com/',
  currency: 'INR', total_price: '715.00', items_subtotal_price: '998.00', total_discount: '302.00', cod_charges: 19,
  taxes: '0.00', item_count: 2, items: [{ name: 'Whey Protein 1kg', price: '499.00', quantity: 2, product_id: 'P-1' }],
  customer: { firstname: 'Asha', lastname: 'Rao', phone: '+919000000000', email: 'asha@example.invalid' },
  address: { line1: '1 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001', country: 'India' },
  shipping: { name: 'Free Shipping', title: 'Free Shipping', price: '0.00', postpaid_price: 19, method: 'Standard' },
  message_enqueued: true, notify_customer: true, is_abandoned: true, store_platform: 'Shopify',
};

describe('GoKwik live payload shapes', () => {
  it('reads the flat live cart', () => {
    const c = parseGokwikCart(LIVE_FLAT)!;
    expect(c).toMatchObject({
      externalId: 'REQ-1', recoveryUrl: 'https://shop.example?mrid=abc', phone: '+919000000000', email: 'asha@example.invalid',
      name: 'Asha Rao', total: 715, subtotal: 998, discountTotal: 302, currency: 'INR', step: 'payment', dropStage: 'Payment Page',
      providerRisk: 'high', utm: { source: 'facebook', medium: 'paid', campaign: '1202512' },
      address: { line1: '1 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
    });
    expect(c.items).toEqual([{ productId: 'P-1', variantId: undefined, title: 'Whey Protein 1kg', qty: 2, price: 499, image: undefined }]);
    expect(c.createdAt?.toISOString()).toBe('2026-09-09T07:23:34.000Z');
  });
  it('never takes the shipping method as the shopper name', () => {
    const { customer, ...rest } = LIVE_FLAT;
    expect(parseGokwikCart({ ...rest, customer: { phone: customer.phone } })!.name).toBeUndefined();
  });
  it('reads the { carts: [...] } envelope with cart_id and item titles', () => {
    const { carts, skipped } = parseGokwikBody({ carts: [
      { cart_id: 991, is_abandoned: true, customer: { firstname: 'Ravi', lastname: 'K', phone: '9876543210', email: '' }, address: { city: 'Pune', state: 'MH' }, abc_url: 'https://s.example/r/1', total_price: 1299, drop_stage: 'Address Page', items: [{ title: 'Kurta', quantity: 1 }] },
      { cart_id: 992, is_abandoned: 'false', customer: { phone: '9876543211' }, abc_url: 'https://s.example/r/2', total_price: 10 },
    ] });
    expect(carts).toHaveLength(1);
    expect(carts[0]).toMatchObject({ externalId: '991', name: 'Ravi K', phone: '+919876543210', total: 1299, step: 'address', recoveryUrl: 'https://s.example/r/1' });
    expect(carts[0]!.items[0]).toMatchObject({ title: 'Kurta', qty: 1 });
    expect(skipped).toEqual(['GoKwik marked the cart as not abandoned']);
  });
  it('reads the older { customer, cart } shape', () => {
    const c = parseGokwikCarts({ customer: { firstname: 'Meera', phone: '9876500000', email: 'm@example.invalid' }, cart: { abc_url: 'https://s.example/r/9', total_price: '450', drop_stage: 'payment failed' } });
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ name: 'Meera', phone: '+919876500000', recoveryUrl: 'https://s.example/r/9', total: 450, step: 'payment' });
  });
  it('explains what it skipped', () => {
    expect(parseGokwikBody({ hello: 'world' }).skipped).toEqual(['No phone, email or recovery link on the cart']);
    expect(parseGokwikBody({ carts: [] }).skipped).toEqual(['No cart found in the payload']);
    expect(parseGokwikBody('x{').skipped).toEqual(['Body is not JSON']);
  });
});

describe('helpers', () => {
  it('parseRiskFlag', () => {
    expect(parseRiskFlag('HIGH')).toBe('high');
    expect(parseRiskFlag('moderate')).toBe('medium');
    expect(parseRiskFlag('Low risk')).toBe('low');
    expect(parseRiskFlag('')).toBeUndefined();
    expect(parseRiskFlag('weird')).toBeUndefined();
  });
  it('stepFromStage', () => {
    expect(stepFromStage('OTP_VERIFIED')).toBe('identify');
    expect(stepFromStage('address_added')).toBe('address');
    expect(stepFromStage('upi_failed')).toBe('payment');
    expect(stepFromStage(undefined)).toBe('cart');
  });
  it('capRaw truncates big payloads', () => {
    expect(capRaw({ a: 1 })).toEqual({ a: 1 });
    const big = capRaw({ s: 'x'.repeat(20000) }, 100) as { truncated: boolean; head: string };
    expect(big.truncated).toBe(true);
    expect(big.head).toHaveLength(100);
  });
});

describe('parseShopifyCheckout', () => {
  it('maps the REST checkout webhook', () => {
    const c = parseShopifyCheckout({
      id: 987, token: 'tok123', abandoned_checkout_url: 'https://shop/recover',
      email: 'a@b.co', phone: null,
      customer: { id: 55, first_name: 'Asha', last_name: 'R', phone: '9876500000' },
      line_items: [{ title: 'Tee', quantity: 2, price: '499.00', variant_id: 1, product_id: 2 }],
      subtotal_price: '998.00', total_price: '1048.00', total_discounts: '0.00', currency: 'INR',
      shipping_address: { address1: '12 MG Road', city: 'Pune', province: 'MH', zip: '411001', name: 'Asha R' },
      discount_codes: [{ code: 'save10' }],
      landing_site: '/?utm_source=ig',
    });
    expect(c.token).toBe('tok123');
    expect(c.externalId).toBe('987');
    expect(c.recoveryUrl).toBe('https://shop/recover');
    expect(c.phone).toBe('+919876500000');
    expect(c.customerKey).toBe('sc:55');
    expect(c.total).toBe(1048);
    expect(c.step).toBe('address');
    expect(c.address?.pincode).toBe('411001');
    expect(c.discountCode).toBe('SAVE10');
    expect(c.utm?.source).toBe('ig');
  });
});
