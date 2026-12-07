import { describe, expect, it } from 'vitest';
import { planExpiry, pointsForOrder, redeemProblem, rupeesFor, type LedgerEvent, type Program } from './points';

const program: Program = { enabled: true, pointsPer100: 5, rupeePerPoint: 0.5, minRedeem: 100, expiryDays: 365 };
const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe('earning and value', () => {
  it('floors points on the order value', () => {
    expect(pointsForOrder(1999, program)).toBe(99);
    expect(pointsForOrder(99, program)).toBe(4);
    expect(pointsForOrder(0, program)).toBe(0);
    expect(pointsForOrder(-50, program)).toBe(0);
    expect(pointsForOrder(1000, { pointsPer100: 0 })).toBe(0);
  });

  it('converts points to rupees with paise precision', () => {
    expect(rupeesFor(150, program)).toBe(75);
    expect(rupeesFor(3, { rupeePerPoint: 0.333 })).toBe(1);
  });
});

describe('redeemProblem', () => {
  it('allows a valid redemption', () => expect(redeemProblem(200, 500, program)).toBeNull());
  it('rejects when the program is off', () => expect(redeemProblem(200, 500, { ...program, enabled: false })).toMatch(/off/));
  it('rejects fractions and non-positive values', () => {
    expect(redeemProblem(1.5, 500, program)).toMatch(/whole/);
    expect(redeemProblem(0, 500, program)).toMatch(/whole/);
  });
  it('enforces the minimum and the balance', () => {
    expect(redeemProblem(50, 500, program)).toMatch(/minimum/);
    expect(redeemProblem(600, 500, program)).toMatch(/available/);
  });
});

describe('planExpiry', () => {
  const earn = (ref: string, points: number, at: string, expires: string, orderId?: string): LedgerEvent =>
    ({ ref, kind: 'earn', points, at: d(at), expiresAt: d(expires), orderId });

  it('expires the unspent remainder of a lot at its expiry date', () => {
    const plan = planExpiry([earn('e1', 100, '2026-01-01', '2026-06-01')], d('2026-07-01'));
    expect(plan).toEqual([{ lotRef: 'e1', points: 100, at: d('2026-06-01') }]);
  });

  it('does nothing before expiry', () => {
    expect(planExpiry([earn('e1', 100, '2026-01-01', '2026-06-01')], d('2026-05-31'))).toEqual([]);
  });

  it('spends the oldest points first', () => {
    const plan = planExpiry([
      earn('e1', 100, '2026-01-01', '2026-06-01'),
      earn('e2', 100, '2026-02-01', '2026-07-01'),
      { ref: 'r1', kind: 'redeem', points: -150, at: d('2026-03-01') },
    ], d('2026-08-01'));
    expect(plan).toEqual([{ lotRef: 'e2', points: 50, at: d('2026-07-01') }]);
  });

  it('a reversal takes its own order\'s points first', () => {
    const plan = planExpiry([
      earn('e1', 100, '2026-01-01', '2026-06-01', 'o1'),
      earn('e2', 80, '2026-02-01', '2026-07-01', 'o2'),
      { ref: 'rev:o2', kind: 'reverse', points: -80, at: d('2026-02-10'), orderId: 'o2' },
    ], d('2026-08-01'));
    expect(plan).toEqual([{ lotRef: 'e1', points: 100, at: d('2026-06-01') }]);
  });

  it('points spent after a lot lapsed cannot come from that lot', () => {
    const plan = planExpiry([
      earn('e1', 100, '2026-01-01', '2026-02-01'),
      earn('e2', 100, '2026-01-15', '2026-12-01'),
      { ref: 'r1', kind: 'redeem', points: -60, at: d('2026-03-01') },
    ], d('2026-12-02'));
    expect(plan).toEqual([
      { lotRef: 'e1', points: 100, at: d('2026-02-01') },
      { lotRef: 'e2', points: 40, at: d('2026-12-01') },
    ]);
  });

  it('ignores existing expire entries so re-running is stable', () => {
    const events: LedgerEvent[] = [earn('e1', 100, '2026-01-01', '2026-06-01')];
    const first = planExpiry(events, d('2026-07-01'));
    const again = planExpiry([...events, { ref: 'expire:e1', kind: 'expire', points: -100, at: d('2026-06-01') }], d('2026-07-01'));
    expect(again).toEqual(first);
  });

  it('never expires lots without an expiry date', () => {
    expect(planExpiry([{ ref: 'a1', kind: 'adjust', points: 50, at: d('2020-01-01'), expiresAt: null }], d('2026-01-01'))).toEqual([]);
  });
});
