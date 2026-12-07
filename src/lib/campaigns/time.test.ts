import { describe, it, expect } from 'vitest';
import { tzOffsetMinutes, utcToZonedInput, zonedToUtc } from './time';

describe('timezones', () => {
  it('knows IST is +5:30', () => {
    expect(tzOffsetMinutes(new Date('2026-12-08T00:00:00Z'), 'Asia/Kolkata')).toBe(330);
  });
  it('converts wall time in IST to UTC', () => {
    expect(zonedToUtc('2026-12-08T19:30', 'Asia/Kolkata')?.toISOString()).toBe('2026-12-08T14:00:00.000Z');
  });
  it('handles DST zones', () => {
    expect(zonedToUtc('2026-07-01T09:00', 'Europe/London')?.toISOString()).toBe('2026-07-01T08:00:00.000Z');
    expect(zonedToUtc('2026-12-01T09:00', 'Europe/London')?.toISOString()).toBe('2026-12-01T09:00:00.000Z');
  });
  it('round-trips to an input value', () => {
    expect(utcToZonedInput(new Date('2026-12-08T14:00:00Z'), 'Asia/Kolkata')).toBe('2026-12-08T19:30');
  });
  it('rejects junk', () => {
    expect(zonedToUtc('tomorrow', 'Asia/Kolkata')).toBeNull();
  });
});
