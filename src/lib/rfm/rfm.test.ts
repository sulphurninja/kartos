import { describe, it, expect } from 'vitest';
import { classify, computeRfm, daysBetween, type RfmInput } from './rfm';
import { TIERS, TIER_ORDER } from './tiers';

describe('classify', () => {
  it('puts every (r,f,m) combination in exactly one known tier', () => {
    for (let r = 1; r <= 5; r++)
      for (let f = 1; f <= 5; f++)
        for (let m = 1; m <= 5; m++)
          for (const freq of [1, 2, 6]) {
            const tier = classify(r, f, m, freq);
            expect(TIER_ORDER).toContain(tier);
          }
  });

  it('separates best customers who are still active from those gone cold', () => {
    expect(classify(5, 5, 5, 9)).toBe('champion');
    expect(classify(1, 5, 5, 9)).toBe('cant_lose');
    expect(classify(2, 3, 2, 4)).toBe('at_risk');
  });

  it('treats a recent single order as new, a recent big single order as big spender', () => {
    expect(classify(5, 1, 2, 1)).toBe('new');
    expect(classify(5, 1, 5, 1)).toBe('big_spender');
  });

  it('puts long-quiet low-frequency buyers in hibernating then lost', () => {
    expect(classify(2, 1, 1, 1)).toBe('hibernating');
    expect(classify(1, 1, 1, 1)).toBe('lost');
  });

  it('has a playbook for every tier', () => {
    for (const t of TIER_ORDER) {
      expect(TIERS[t].label.length).toBeGreaterThan(0);
      expect(TIERS[t].play.length).toBeGreaterThan(0);
    }
  });
});

describe('computeRfm', () => {
  it('returns an empty map for no customers', () => {
    expect(computeRfm([]).size).toBe(0);
  });

  it('scores relative to the brand: recent+frequent+high-spend beats old+once+low', () => {
    const customers: RfmInput[] = [];
    for (let i = 0; i < 100; i++) {
      customers.push({ key: `c${i}`, recencyDays: i * 3, frequency: 1 + (i % 7), monetary: 500 + i * 50 });
    }
    customers.push({ key: 'star', recencyDays: 1, frequency: 12, monetary: 90000 });
    customers.push({ key: 'ghost', recencyDays: 400, frequency: 1, monetary: 100 });

    const res = computeRfm(customers);
    expect(res.get('star')).toMatchObject({ r: 5, f: 5, m: 5, tier: 'champion' });
    expect(res.get('ghost')).toMatchObject({ r: 1, f: 1, m: 1, tier: 'lost' });
  });

  it('keeps one-order customers at F=1 even when most of the brand is one-order', () => {
    const customers: RfmInput[] = [];
    for (let i = 0; i < 90; i++) customers.push({ key: `o${i}`, recencyDays: i, frequency: 1, monetary: 1000 });
    for (let i = 0; i < 10; i++) customers.push({ key: `r${i}`, recencyDays: i, frequency: 2 + i, monetary: 3000 });
    const res = computeRfm(customers);
    expect(res.get('o0')!.f).toBe(1);
    expect(res.get('r9')!.f).toBe(5);
    expect(res.get('r0')!.f).toBeGreaterThanOrEqual(2);
  });

  it('gives tied customers the same score', () => {
    const customers: RfmInput[] = Array.from({ length: 20 }, (_, i) => ({
      key: `t${i}`, recencyDays: 30, frequency: 1, monetary: 1000,
    }));
    const res = computeRfm(customers);
    const scores = new Set([...res.values()].map((s) => `${s.r}${s.f}${s.m}`));
    expect(scores.size).toBe(1);
  });

  it('classifies every customer', () => {
    const customers: RfmInput[] = Array.from({ length: 57 }, (_, i) => ({
      key: `k${i}`, recencyDays: (i * 13) % 300, frequency: 1 + (i % 5), monetary: ((i * 977) % 20000) + 100,
    }));
    const res = computeRfm(customers);
    expect(res.size).toBe(57);
    for (const s of res.values()) expect(TIER_ORDER).toContain(s.tier);
  });
});

describe('daysBetween', () => {
  it('counts whole days and never goes negative', () => {
    expect(daysBetween(new Date('2026-01-01'), new Date('2026-01-11'))).toBe(10);
    expect(daysBetween(new Date('2026-01-11'), new Date('2026-01-01'))).toBe(0);
  });
});
