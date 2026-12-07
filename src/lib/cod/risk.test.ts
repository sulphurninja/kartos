import { describe, it, expect } from 'vitest';
import { addressIssues, scoreCodRisk, type CodRiskInput } from './risk';

// 2pm IST: not odd hours.
const DAYTIME = new Date('2026-11-10T08:30:00Z');
const GOOD_ADDRESS = { address1: 'Flat 402, Shanti Apartments, MG Road', city: 'Pune' };

const base = (over: Partial<CodRiskInput> = {}): CodRiskInput => ({
  orderValue: 1000,
  storeAov: 1000,
  history: { orders: 0, delivered: 0, rto: 0 },
  isFirstOrder: false,
  pincode: '411001',
  address: GOOD_ADDRESS,
  placedAt: DAYTIME,
  phone: '+919876543210',
  lineItems: [{ title: 'Tee', qty: 1 }],
  ...over,
});

describe('scoreCodRisk', () => {
  it('a clean repeat order is low risk', () => {
    const r = scoreCodRisk(base({ history: { orders: 4, delivered: 4, rto: 0 } }));
    expect(r.band).toBe('low');
    expect(r.score).toBeLessThan(15);
    expect(r.reasons[0]).toMatch(/4 earlier orders delivered/);
  });

  it('a neutral order sits at the base score with no reasons', () => {
    const r = scoreCodRisk(base());
    expect(r.score).toBe(15);
    expect(r.reasons).toEqual([]);
    expect(r.band).toBe('low');
  });

  it('past RTOs dominate, and their rate adds more', () => {
    const one = scoreCodRisk(base({ history: { orders: 3, delivered: 2, rto: 1 } }));
    const two = scoreCodRisk(base({ history: { orders: 3, delivered: 1, rto: 2 } }));
    expect(two.score).toBeGreaterThan(one.score);
    expect(two.reasons[0]).toBe('Refused 2 earlier orders (RTO)');
    expect(two.reasons).toContain('RTO on 67% of their orders');
    // Delivered history does not offset when there are RTOs.
    expect(one.reasons.some((x) => /delivered/.test(x))).toBe(false);
  });

  it('stacks first order, big basket, bad pincode and checkout flag into high risk', () => {
    const r = scoreCodRisk(base({
      isFirstOrder: true,
      orderValue: 3500, storeAov: 1000,
      pincodeStats: { orders: 40, rto: 16 },
      providerRisk: 'high',
    }));
    expect(r.band).toBe('high');
    expect(r.score).toBeGreaterThanOrEqual(65);
    expect(r.reasons).toEqual(expect.arrayContaining([
      'First order from this shopper',
      'Order is 3.5× your average order',
      'Pincode 411001 has 40% RTO (16/40)',
      'Checkout flagged it high risk',
    ]));
  });

  it('ignores pincode stats with too few orders, but always honours the blocklist', () => {
    expect(scoreCodRisk(base({ pincodeStats: { orders: 3, rto: 3 } })).score).toBe(15);
    const blocked = scoreCodRisk(base({ blockedPincodes: ['411001'] }));
    expect(blocked.score).toBe(45);
    expect(blocked.reasons[0]).toMatch(/blocklist/);
  });

  it('rewards clean pincodes and low checkout flags', () => {
    const r = scoreCodRisk(base({ pincodeStats: { orders: 50, rto: 1 }, providerRisk: 'low' }));
    expect(r.score).toBe(5);
  });

  it('flags missing phone, odd hours and bulk quantity of one SKU', () => {
    const r = scoreCodRisk(base({
      phone: undefined,
      placedAt: new Date('2026-11-10T21:30:00Z'), // 3am IST
      lineItems: [{ title: 'Phone case', qty: 10 }, { title: 'Tee', qty: 1 }],
    }));
    expect(r.reasons).toEqual(expect.arrayContaining(['No phone number to confirm on', 'Placed at 3:00 at night', '10 units of “Phone case”']));
    expect(r.score).toBe(15 + 15 + 5 + 15);
  });

  it('respects a custom high-risk threshold and clamps to 0-100', () => {
    const r = scoreCodRisk(base({ isFirstOrder: true, providerRisk: 'medium', highRiskScore: 30 }));
    expect(r.score).toBe(31);
    expect(r.band).toBe('high');
    const max = scoreCodRisk(base({
      history: { orders: 2, delivered: 0, rto: 2 }, isFirstOrder: true, orderValue: 9000, blockedPincodes: ['411001'],
      pincodeStats: { orders: 10, rto: 9 }, providerRisk: 'high', phone: undefined, address: { address1: '12' },
    }));
    expect(max.score).toBe(100);
    const min = scoreCodRisk(base({ history: { orders: 9, delivered: 9, rto: 0 }, providerRisk: 'low', pincodeStats: { orders: 100, rto: 0 } }));
    expect(min.score).toBe(0);
  });

  it('sorts reasons by contribution', () => {
    const r = scoreCodRisk(base({ isFirstOrder: true, providerRisk: 'high' }));
    expect(r.factors.map((x) => x.points)).toEqual([20, 8]);
  });
});

describe('addressIssues', () => {
  it('spots weak addresses', () => {
    expect(addressIssues(undefined)).toEqual([{ points: 15, reason: 'No street address' }]);
    expect(addressIssues({ address1: '1234 5678' }).map((x) => x.reason)).toEqual(['Address is only numbers']);
    expect(addressIssues({ address1: 'Near temple' }).map((x) => x.reason)).toEqual(['Address is very short', 'No house or flat number in the address']);
    expect(addressIssues({ address1: 'Shanti Apartments, behind the market', address2: 'Kothrud' }).map((x) => x.reason)).toEqual(['No house or flat number in the address']);
    expect(addressIssues(GOOD_ADDRESS)).toEqual([]);
  });
});
