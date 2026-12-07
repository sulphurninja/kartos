import { describe, expect, it } from 'vitest';
import { addDaysKey, axisLabels, dayKey, dayKeys, fillSeries, pctChange, resolveRange, startOfDay } from './range';

const IST = 'Asia/Kolkata';

describe('day keys', () => {
  it('buckets an instant by the workspace timezone', () => {
    // 20:00 UTC on 1 Mar is 01:30 IST on 2 Mar.
    expect(dayKey(new Date('2026-03-01T20:00:00Z'), IST)).toBe('2026-03-02');
    expect(dayKey(new Date('2026-03-01T20:00:00Z'), 'UTC')).toBe('2026-03-01');
  });

  it('finds the start of a local day', () => {
    expect(startOfDay('2026-03-02', IST).toISOString()).toBe('2026-03-01T18:30:00.000Z');
    expect(startOfDay('2026-03-02', 'UTC').toISOString()).toBe('2026-03-02T00:00:00.000Z');
  });

  it('adds days across month and year ends', () => {
    expect(addDaysKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysKey('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('lists each day in [start, end)', () => {
    const keys = dayKeys(startOfDay('2026-03-01', IST), startOfDay('2026-03-04', IST), IST);
    expect(keys).toEqual(['2026-03-01', '2026-03-02', '2026-03-03']);
  });
});

describe('resolveRange', () => {
  const now = new Date('2026-03-10T06:00:00Z'); // 11:30 IST, 10 Mar

  it('defaults to the last 30 days including today', () => {
    const r = resolveRange({}, IST, now);
    expect(r.key).toBe('30d');
    expect(r.days).toBe(30);
    expect(r.end.toISOString()).toBe(startOfDay('2026-03-11', IST).toISOString());
    expect(r.start.toISOString()).toBe(startOfDay('2026-02-09', IST).toISOString());
    expect(r.prevEnd.getTime()).toBe(r.start.getTime());
    expect(r.prevStart.toISOString()).toBe(startOfDay('2026-01-10', IST).toISOString());
  });

  it('handles presets', () => {
    expect(resolveRange({ range: '7d' }, IST, now).days).toBe(7);
    expect(resolveRange({ range: '12m' }, IST, now).days).toBe(365);
    expect(resolveRange({ range: 'nonsense' }, IST, now).key).toBe('30d');
  });

  it('resolves a custom range, swapping reversed dates and clamping to today', () => {
    const r = resolveRange({ range: 'custom', from: '2026-03-05', to: '2026-03-01' }, IST, now);
    expect(r.key).toBe('custom');
    expect(r.days).toBe(5);
    expect(r.start.toISOString()).toBe(startOfDay('2026-03-01', IST).toISOString());
    const future = resolveRange({ range: 'custom', from: '2026-03-08', to: '2026-04-30' }, IST, now);
    expect(future.end.toISOString()).toBe(startOfDay('2026-03-11', IST).toISOString());
    expect(future.days).toBe(3);
  });

  it('falls back to 30 days for an invalid custom range', () => {
    expect(resolveRange({ range: 'custom', from: 'x', to: '2026-03-01' }, IST, now).key).toBe('30d');
  });

  it('caps very long ranges', () => {
    expect(resolveRange({ range: 'custom', from: '2015-01-01', to: '2026-03-01' }, IST, now).days).toBe(731);
  });
});

describe('series helpers', () => {
  it('fills missing days with empty rows', () => {
    const out = fillSeries(['a', 'b', 'c'], [{ day: 'b', v: 2 }], (day) => ({ day, v: 0 }));
    expect(out).toEqual([{ day: 'a', v: 0 }, { day: 'b', v: 2 }, { day: 'c', v: 0 }]);
  });

  it('picks evenly spaced axis labels including both ends', () => {
    const keys = Array.from({ length: 30 }, (_, i) => addDaysKey('2026-03-01', i));
    const labels = axisLabels(keys, 4);
    expect(labels).toHaveLength(4);
    expect(labels[0]).toMatch(/1/);
    expect(labels[3]).toMatch(/30/);
  });

  it('computes percent change, null without a baseline', () => {
    expect(pctChange(150, 100)).toBe(50);
    expect(pctChange(50, 100)).toBe(-50);
    expect(pctChange(10, 0)).toBeNull();
  });
});
