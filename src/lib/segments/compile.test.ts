import { describe, it, expect } from 'vitest';
import { compileSegment, describeRules } from './compile';

const WS = '64b7f0c2a1b2c3d4e5f60718';
const NOW = new Date('2026-12-01T00:00:00Z');

describe('compileSegment', () => {
  it('maps numeric fields and drops invalid rules', () => {
    const f = compileSegment(WS, 'all', [
      { field: 'orders', op: 'gte', value: 3 },
      { field: 'spent', op: 'gte', value: 'abc' },
      { field: 'bogus', op: 'eq', value: 1 },
    ], NOW) as Record<string, any>;
    expect(f.$and).toEqual([{ 'stats.ordersCount': { $gte: 3 } }]);
  });
  it('turns day windows into dates', () => {
    const f = compileSegment(WS, 'all', [{ field: 'lastOrderDays', op: 'gte', value: 90 }], NOW) as Record<string, any>;
    expect(f.$and[0]['stats.lastOrderAt'].$lt.toISOString()).toBe('2026-09-02T00:00:00.000Z');
  });
  it('keeps only known tiers and supports any-of', () => {
    const f = compileSegment(WS, 'any', [{ field: 'tier', op: 'in', value: ['cant_lose', 'nope', 'at_risk'] }], NOW) as Record<string, any>;
    expect(f.$or).toEqual([{ 'rfm.tier': { $in: ['cant_lose', 'at_risk'] } }]);
  });
  it('returns the base filter when no rule is valid', () => {
    const f = compileSegment(WS, 'all', [], NOW) as Record<string, any>;
    expect(f.$and).toBeUndefined();
    expect(f['stats.ordersCount']).toEqual({ $gte: 1 });
  });
});

describe('describeRules', () => {
  it('reads like a sentence', () => {
    expect(describeRules([{ field: 'spent', op: 'gte', value: 5000 }, { field: 'lastOrderDays', op: 'gte', value: 60 }], 'all'))
      .toBe('spent at least ₹5,000 · no order for 60+ days');
  });
});
