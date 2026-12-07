import { describe, expect, it } from 'vitest';
import { averageRetention, buildCohortTable, monthIndex, monthLabel } from './cohorts';

describe('cohorts', () => {
  const jan = monthIndex(2026, 1);
  const feb = monthIndex(2026, 2);
  const mar = monthIndex(2026, 3);

  it('indexes months so offsets are subtraction', () => {
    expect(feb - jan).toBe(1);
    expect(monthIndex(2027, 1) - monthIndex(2026, 12)).toBe(1);
    expect(monthLabel(jan)).toMatch(/Jan/);
    expect(monthLabel(jan)).toMatch(/2026/);
  });

  const rows = [
    { cohort: jan, offset: 0, customers: 100 },
    { cohort: jan, offset: 1, customers: 20 },
    { cohort: jan, offset: 2, customers: 10 },
    { cohort: feb, offset: 0, customers: 50 },
    { cohort: feb, offset: 1, customers: 15 },
    { cohort: mar, offset: 0, customers: 40 },
  ];

  it('builds retention with nulls for months that have not happened', () => {
    const t = buildCohortTable(rows, [jan, feb, mar], mar, 3);
    expect(t[0]!.size).toBe(100);
    expect(t[0]!.cells).toEqual([1, 0.2, 0.1, null]);
    expect(t[1]!.cells).toEqual([1, 0.3, null, null]);
    expect(t[2]!.cells).toEqual([1, null, null, null]);
    expect(t[1]!.counts).toEqual([50, 15, null, null]);
  });

  it('treats a missing cell in a past month as zero, not null', () => {
    const t = buildCohortTable([{ cohort: jan, offset: 0, customers: 10 }], [jan], mar, 2);
    expect(t[0]!.cells).toEqual([1, 0, 0]);
  });

  it('weights the average by cohort size, using only cohorts that reached the offset', () => {
    const t = buildCohortTable(rows, [jan, feb, mar], mar, 3);
    const avg = averageRetention(t, 3);
    expect(avg[0]).toBe(1);
    expect(avg[1]).toBeCloseTo(35 / 150);
    expect(avg[2]).toBeCloseTo(0.1);
    expect(avg[3]).toBeNull();
  });
});
