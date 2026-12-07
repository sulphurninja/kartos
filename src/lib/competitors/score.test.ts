import { describe, expect, it } from 'vitest';
import { winnerScore, winnerTier } from './score';

describe('winnerScore', () => {
  it('rewards ads that run long, scale and spread', () => {
    expect(winnerScore({ days: 117, variants: 3, platforms: ['FACEBOOK', 'INSTAGRAM', 'MESSENGER', 'THREADS'] })).toBe(88);
    expect(winnerScore({ days: 3, variants: 1, platforms: ['INSTAGRAM'] })).toBe(6);
  });
  it('caps at 100 and discounts stopped ads', () => {
    expect(winnerScore({ days: 400, variants: 64, platforms: ['a', 'b', 'c', 'd', 'e'] })).toBe(100);
    expect(winnerScore({ days: 90, active: false })).toBe(36);
  });
  it('maps scores to tiers', () => {
    expect([85, 65, 45, 10].map(winnerTier)).toEqual(['legendary', 'epic', 'rare', 'rising']);
  });
});
