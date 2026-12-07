/**
 * Monthly cohort retention, pure. Months are integer indexes
 * (year * 12 + month0), which makes offsets plain subtraction.
 */
export const monthIndex = (year: number, month1: number) => year * 12 + (month1 - 1);
export const monthLabel = (idx: number) =>
  new Date(Date.UTC(Math.floor(idx / 12), idx % 12, 1)).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });

export interface CohortCell { offset: number; customers: number }
export interface CohortRow {
  cohort: number;
  label: string;
  size: number;
  /** Retention per month offset (M0..Mn), 0-1, or null when that month hasn't happened yet. */
  cells: Array<number | null>;
  counts: Array<number | null>;
}

/**
 * Build the cohort table. `rows` holds distinct customers per (cohort,
 * offset); offset 0 is the cohort size. `current` is this month's index:
 * cells beyond it are null (not zero) because they haven't happened.
 */
export function buildCohortTable(rows: Array<{ cohort: number; offset: number; customers: number }>, cohorts: number[], current: number, maxOffset = 6): CohortRow[] {
  const by = new Map<string, number>();
  for (const r of rows) by.set(`${r.cohort}:${r.offset}`, r.customers);
  return cohorts.map((cohort) => {
    const size = by.get(`${cohort}:0`) ?? 0;
    const counts: Array<number | null> = [];
    const cells: Array<number | null> = [];
    for (let o = 0; o <= maxOffset; o++) {
      if (cohort + o > current) { counts.push(null); cells.push(null); continue; }
      const n = by.get(`${cohort}:${o}`) ?? 0;
      counts.push(n);
      cells.push(size ? n / size : 0);
    }
    return { cohort, label: monthLabel(cohort), size, cells, counts };
  });
}

/** Customer-weighted average retention per offset across cohorts that reached it. */
export function averageRetention(table: CohortRow[], maxOffset = 6): Array<number | null> {
  const out: Array<number | null> = [];
  for (let o = 0; o <= maxOffset; o++) {
    let num = 0;
    let den = 0;
    for (const r of table) {
      const c = r.counts[o];
      if (c == null || !r.size) continue;
      num += c;
      den += r.size;
    }
    out.push(den ? num / den : null);
  }
  return out;
}
