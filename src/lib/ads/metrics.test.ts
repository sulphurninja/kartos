import { describe, it, expect } from 'vitest';
import { blended, detectFatigue, istDate, istDayStart, lastDays, purchasesFrom, ratios, sumRows, type DailyAdRow } from './metrics';

const day = (i: number, over: Partial<DailyAdRow> = {}): DailyAdRow => ({
  date: `2026-11-${String(i + 1).padStart(2, '0')}`,
  adId: 'ad1', spend: 1000, impressions: 10_000, reach: 5000, clicks: 200, linkClicks: 200, purchases: 2, purchaseValue: 3000,
  ...over,
});

describe('purchasesFrom', () => {
  it('takes the highest-priority purchase type instead of summing duplicates', () => {
    expect(purchasesFrom([
      { action_type: 'offsite_conversion.fb_pixel_purchase', value: '4' },
      { action_type: 'purchase', value: '4' },
      { action_type: 'omni_purchase', value: '5' },
    ])).toBe(5);
    expect(purchasesFrom([{ action_type: 'purchase', value: '3' }])).toBe(3);
    expect(purchasesFrom([{ action_type: 'link_click', value: '30' }])).toBe(0);
    expect(purchasesFrom(undefined)).toBe(0);
  });
});

describe('ratios', () => {
  it('returns null instead of fake zeros when there is no denominator', () => {
    const r = ratios(sumRows([]));
    expect(r.roas).toBeNull();
    expect(r.cpa).toBeNull();
    expect(r.ctr).toBeNull();
    expect(r.cpm).toBeNull();
  });
  it('computes ROAS, CPA, CTR and CPM', () => {
    const r = ratios(sumRows([day(0), day(1)]));
    expect(r.roas).toBe(3);
    expect(r.cpa).toBe(500);
    expect(r.ctr).toBeCloseTo(0.02);
    expect(r.cpm).toBe(100);
  });
});

describe('blended', () => {
  it('computes MER from Shopify revenue and how much Meta claims', () => {
    const b = blended({ spend: 100_000, metaRevenue: 400_000, shopifyRevenue: 250_000, shopifyOrders: 200 });
    expect(b.metaRoas).toBe(4);
    expect(b.mer).toBe(2.5);
    expect(b.claimShare).toBe(1.6);
    expect(b.blendedCpa).toBe(500);
  });
  it('handles zero spend and zero revenue', () => {
    const b = blended({ spend: 0, metaRevenue: 0, shopifyRevenue: 0, shopifyOrders: 0 });
    expect(b.mer).toBeNull();
    expect(b.metaRoas).toBeNull();
    expect(b.claimShare).toBeNull();
    expect(b.blendedCpa).toBeNull();
  });
});

describe('detectFatigue', () => {
  it('flags an ad whose CTR fell 25%+ at high frequency', () => {
    const rows = [0, 1, 2].map((i) => day(i)).concat([3, 4, 5].map((i) => day(i, { linkClicks: 120, clicks: 120 })));
    const r = detectFatigue(rows, 3.4);
    expect(r.fatigued).toBe(true);
    expect(r.drop).toBeCloseTo(0.4);
    expect(r.baselineCtr).toBeCloseTo(0.02);
    expect(r.recentCtr).toBeCloseTo(0.012);
  });
  it('does not flag a CTR drop at low frequency', () => {
    const rows = [0, 1, 2].map((i) => day(i)).concat([3, 4, 5].map((i) => day(i, { linkClicks: 120 })));
    expect(detectFatigue(rows, 1.8).fatigued).toBe(false);
  });
  it('does not flag high frequency with a steady CTR', () => {
    const rows = [0, 1, 2, 3, 4, 5].map((i) => day(i, { linkClicks: i > 2 ? 180 : 200 }));
    const r = detectFatigue(rows, 4);
    expect(r.fatigued).toBe(false);
    expect(r.drop).toBeCloseTo(0.1);
  });
  it('needs enough days and impressions', () => {
    expect(detectFatigue([day(0), day(1), day(2)], 5).reason).toMatch(/Not enough days/);
    const thin = [0, 1, 2, 3, 4, 5].map((i) => day(i, { impressions: 100, linkClicks: i > 2 ? 1 : 5 }));
    expect(detectFatigue(thin, 5).fatigued).toBe(false);
  });
  it('estimates frequency from daily rows when period frequency is missing, and sees it rising', () => {
    const rows = [0, 1, 2].map((i) => day(i, { reach: 5000 })).concat([3, 4, 5].map((i) => day(i, { reach: 2500, linkClicks: 100 })));
    const r = detectFatigue(rows);
    expect(r.frequencyRising).toBe(true);
    expect(r.frequency).toBeCloseTo(60_000 / 22_500);
    expect(r.fatigued).toBe(false); // 2.67 < 3
    expect(detectFatigue(rows, null, { frequencyThreshold: 2.5 }).fatigued).toBe(true);
  });
  it('ignores zero-impression days and sorts by date', () => {
    const rows = [day(5, { linkClicks: 100 }), day(0), day(1), day(2), day(3, { linkClicks: 100 }), day(4, { linkClicks: 100 }), day(9, { impressions: 0 })];
    expect(detectFatigue(rows, 3).fatigued).toBe(true);
  });
});

describe('IST dates', () => {
  it('rolls over at midnight India time', () => {
    expect(istDate(new Date('2026-12-05T18:29:00Z'))).toBe('2026-12-05');
    expect(istDate(new Date('2026-12-05T18:31:00Z'))).toBe('2026-12-06');
    expect(istDayStart('2026-12-06').toISOString()).toBe('2026-12-05T18:30:00.000Z');
    expect(lastDays(3, new Date('2026-12-06T06:00:00Z'))).toEqual(['2026-12-04', '2026-12-05', '2026-12-06']);
  });
});
