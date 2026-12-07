import { describe, expect, it } from 'vitest';
import { buildMoves, type MoveFacts } from './moves';

const base = (): MoveFacts => ({
  tiers: {},
  presets: {},
  abandoned30d: { count: 0, value: 0 },
  orders30d: { orders: 0, codOrders: 0, aov: 0 },
  codRto90d: { codOrders: 0, rto: 0 },
  rtoCost: 150,
  riskyPincodes: [],
  slippingHighSpenders: { count: 0, spent: 0, threshold: 5000 },
  segmentNames: [],
  competitorDrops: [],
  fatiguedAds: [],
});

const ids = (f: MoveFacts) => buildMoves(f).map((m) => m.id);

describe('buildMoves', () => {
  it('proposes nothing for an empty store', () => {
    expect(buildMoves(base())).toEqual([]);
  });

  it('proposes cart recovery only when carts are abandoned and no journey is live', () => {
    const f = { ...base(), abandoned30d: { count: 40, value: 100_000 } };
    const m = buildMoves(f).find((x) => x.id === 'preset:cart_recovery')!;
    expect(m.impactValue).toBe(8000);
    expect(m.why).toContain('40 carts');
    expect(ids({ ...f, presets: { cart_recovery: 'active' } })).not.toContain('preset:cart_recovery');
    expect(ids({ ...f, presets: { cart_recovery: 'paused' } })).toContain('preset:cart_recovery');
  });

  it('only estimates COD savings when the RTO rate is known', () => {
    const f = { ...base(), orders30d: { orders: 100, codOrders: 60, aov: 800 } };
    const unknown = buildMoves(f).find((x) => x.id === 'preset:cod_confirmation')!;
    expect(unknown.impactValue).toBe(0);
    expect(unknown.impact).toBeUndefined();
    const known = buildMoves({ ...f, codRto90d: { codOrders: 200, rto: 50 } }).find((x) => x.id === 'preset:cod_confirmation')!;
    // 60 COD orders * 25% RTO * 20% prevented * ₹150
    expect(known.impactValue).toBeCloseTo(450);
    expect(ids({ ...f, orders30d: { orders: 100, codOrders: 10, aov: 800 } })).not.toContain('preset:cod_confirmation');
  });

  it('blocks risky pincodes worst first', () => {
    const f = { ...base(), riskyPincodes: [{ pincode: '110001', codOrders: 10, rto: 4 }, { pincode: '400001', codOrders: 12, rto: 9 }] };
    const m = buildMoves(f).find((x) => x.id === 'block:risky_pincodes')!;
    expect(m.action).toMatchObject({ kind: 'block_pincodes', pincodes: ['400001', '110001'] });
    expect(m.impactValue).toBeCloseTo((13 / 3) * 150);
  });

  it('does not propose a segment that already exists', () => {
    const f = { ...base(), slippingHighSpenders: { count: 30, spent: 300_000, threshold: 5000 } };
    expect(ids(f)).toContain('segment:at_risk_high_spenders');
    expect(ids({ ...f, segmentNames: ['At-risk high spenders'] })).not.toContain('segment:at_risk_high_spenders');
  });

  it('sorts by estimated value, highest first', () => {
    const f: MoveFacts = {
      ...base(),
      abandoned30d: { count: 10, value: 10_000 }, // 800
      tiers: { new: { customers: 100, revenue: 0 }, champion: { customers: 10, revenue: 50_000 } },
      orders30d: { orders: 5, codOrders: 0, aov: 1000 }, // second order: 100 * 5% * 1000 = 5000
    };
    const moves = buildMoves(f);
    expect(moves.map((m) => m.id)).toEqual(['preset:second_order', 'preset:cart_recovery', 'preset:review_request']);
    for (let i = 1; i < moves.length; i++) expect(moves[i - 1]!.impactValue).toBeGreaterThanOrEqual(moves[i]!.impactValue);
  });

  it('limits competitor and ad moves to two each with stable ids', () => {
    const f = {
      ...base(),
      competitorDrops: [1, 2, 3].map((i) => ({ id: `c${i}`, competitor: 'X', title: 'T', before: 1000, after: 800, ourProduct: 'P', ourPrice: 900 })),
      fatiguedAds: [1, 2, 3].map((i) => ({ id: `a${i}`, name: 'Ad', ctrNow: 0.005, ctrBefore: 0.02, spend: 5000 })),
    };
    expect(ids(f)).toEqual(['competitor:c1', 'competitor:c2', 'fatigue:a1', 'fatigue:a2']);
  });
});
