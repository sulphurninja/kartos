import { describe, it, expect } from 'vitest';
import {
  customerKeyFor, fromGraphQLOrder, fromWebhookOrder, normaliseEmail, normalisePhone,
  numericId, paymentMethodFrom, utmFromUrl,
} from './normalize';

describe('normalisePhone', () => {
  it('turns Indian local formats into E.164', () => {
    expect(normalisePhone('98765 43210')).toBe('+919876543210');
    expect(normalisePhone('098765-43210')).toBe('+919876543210');
    expect(normalisePhone('919876543210')).toBe('+919876543210');
    expect(normalisePhone('+91 98765 43210')).toBe('+919876543210');
  });
  it('keeps explicit foreign numbers', () => {
    expect(normalisePhone('+1 (415) 555-0100')).toBe('+14155550100');
  });
  it('rejects junk', () => {
    expect(normalisePhone('12345')).toBeUndefined();
    expect(normalisePhone('')).toBeUndefined();
    expect(normalisePhone(null)).toBeUndefined();
  });
});

describe('normaliseEmail', () => {
  it('lowercases and validates', () => {
    expect(normaliseEmail('  Priya@Example.COM ')).toBe('priya@example.com');
    expect(normaliseEmail('not-an-email')).toBeUndefined();
  });
});

describe('paymentMethodFrom', () => {
  it('detects the common Indian COD gateway names', () => {
    for (const g of ['Cash on Delivery (COD)', 'cash_on_delivery', 'GoKwik COD', 'COD']) {
      expect(paymentMethodFrom([g], 'pending')).toBe('cod');
    }
  });
  it('does not mistake words containing "cod" for COD', () => {
    expect(paymentMethodFrom(['Razorpay Secure (UPI, Cards, Wallets, NetBanking)', 'decode'], 'paid')).toBe('prepaid');
  });
  it('is unknown when there is no evidence', () => {
    expect(paymentMethodFrom([], 'pending')).toBe('unknown');
    expect(paymentMethodFrom(['razorpay'], 'pending')).toBe('unknown');
  });
});

describe('ids and utm', () => {
  it('extracts numeric ids from gids', () => {
    expect(numericId('gid://shopify/Order/5551234')).toBe('5551234');
    expect(numericId(5551234)).toBe('5551234');
  });
  it('reads utm from a relative landing site', () => {
    expect(utmFromUrl('/products/serum?utm_source=meta&utm_campaign=diwali')).toEqual({
      source: 'meta', medium: undefined, campaign: 'diwali',
    });
    expect(utmFromUrl('/products/serum')).toBeUndefined();
  });
  it('prefers shopify id, then phone, then email for the customer key', () => {
    expect(customerKeyFor({ shopifyId: '9', phone: '+919876543210' })).toBe('sc:9');
    expect(customerKeyFor({ phone: '+919876543210', email: 'a@b.co' })).toBe('ph:+919876543210');
    expect(customerKeyFor({ email: 'a@b.co' })).toBe('em:a@b.co');
    expect(customerKeyFor(undefined)).toBeUndefined();
  });
});

describe('fromWebhookOrder', () => {
  const payload = {
    id: 820982911946154500,
    created_at: '2026-10-01T19:47:00+05:30',
    cancelled_at: null,
    currency: 'INR',
    total_price: '1400.00',
    subtotal_price: '1400.00',
    total_discounts: '0.00',
    financial_status: 'pending',
    fulfillment_status: null,
    payment_gateway_names: ['Cash on Delivery (COD)'],
    landing_site: '/products/serum?utm_source=whatsapp&utm_medium=recovery',
    customer: { id: 115310627314723950, email: 'Priya@Example.com', phone: null, first_name: 'Priya', last_name: 'Sharma' },
    shipping_address: { phone: '9876543210', name: 'Priya Sharma' },
    line_items: [{ quantity: 1 }, { quantity: 2 }],
    refunds: [{ transactions: [{ kind: 'refund', status: 'success', amount: '151.00' }, { kind: 'refund', status: 'failure', amount: '99.00' }] }],
  };

  it('maps the fields the pipeline relies on', () => {
    const o = fromWebhookOrder(payload);
    expect(o.orderId).toBe(String(payload.id));
    expect(o.total).toBe(1400);
    expect(o.itemCount).toBe(3);
    expect(o.paymentMethod).toBe('cod');
    expect(o.refundedTotal).toBe(151);
    expect(o.fulfillmentStatus).toBe('unfulfilled');
    expect(o.utm).toEqual({ source: 'whatsapp', medium: 'recovery', campaign: undefined });
    expect(o.customer).toEqual({
      shopifyId: String(payload.customer.id), email: 'priya@example.com', phone: '+919876543210', name: 'Priya Sharma',
    });
  });

  it('reads ids from the exact gid string, not the lossy number', () => {
    const o = fromWebhookOrder({
      ...payload,
      id: 820982911946154500,
      admin_graphql_api_id: 'gid://shopify/Order/820982911946154508',
      customer: { ...payload.customer, admin_graphql_api_id: 'gid://shopify/Customer/115310627314723954' },
    });
    expect(o.orderId).toBe('820982911946154508');
    expect(o.customer?.shopifyId).toBe('115310627314723954');
  });

  it('handles a guest order with only a shipping phone', () => {
    const o = fromWebhookOrder({ ...payload, customer: null, email: null });
    expect(customerKeyFor(o.customer)).toBe('ph:+919876543210');
  });
});

describe('fromGraphQLOrder', () => {
  it('maps a bulk export line', () => {
    const o = fromGraphQLOrder({
      id: 'gid://shopify/Order/42',
      createdAt: '2026-09-02T10:00:00Z',
      cancelledAt: null,
      displayFinancialStatus: 'PAID',
      displayFulfillmentStatus: 'FULFILLED',
      totalPriceSet: { shopMoney: { amount: '1249.0', currencyCode: 'INR' } },
      subtotalPriceSet: { shopMoney: { amount: '1249.0', currencyCode: 'INR' } },
      totalDiscountsSet: { shopMoney: { amount: '125.0', currencyCode: 'INR' } },
      totalRefundedSet: { shopMoney: { amount: '0.0', currencyCode: 'INR' } },
      paymentGatewayNames: ['razorpay'],
      currentSubtotalLineItemsQuantity: 2,
      customer: { id: 'gid://shopify/Customer/7', email: 'a@b.co', phone: '+919999999999', firstName: 'A', lastName: null },
    });
    expect(o).toMatchObject({
      orderId: '42', total: 1249, discountTotal: 125, paymentMethod: 'prepaid',
      financialStatus: 'paid', fulfillmentStatus: 'fulfilled', itemCount: 2,
      customer: { shopifyId: '7', email: 'a@b.co', phone: '+919999999999', name: 'A' },
    });
  });
});
