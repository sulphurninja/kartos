/**
 * Date ranges for analytics pages. Pure: no I/O, safe on the client, tested.
 *
 * A range is [start, end): start inclusive, end exclusive, and the compare
 * period is the same length immediately before it. Days are bucketed in the
 * workspace timezone, so "today" means the merchant's today, not UTC's.
 */
export type RangeKey = '7d' | '30d' | '90d' | '12m' | 'custom';

export interface DateRange {
  key: RangeKey;
  start: Date;
  end: Date;
  /** Previous period of equal length, for deltas. */
  prevStart: Date;
  prevEnd: Date;
  days: number;
  label: string;
}

export const RANGE_OPTIONS: Array<{ key: Exclude<RangeKey, 'custom'>; label: string }> = [
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: '90d', label: 'Last 90 days' },
  { key: '12m', label: 'Last 12 months' },
];

const DAY = 86_400_000;
const MAX_DAYS = 731;

/** "YYYY-MM-DD" for an instant, in a timezone. */
export function dayKey(d: Date, tz: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Offset (ms) of a timezone from UTC at a given instant. */
function tzOffset(d: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
}

/** The instant a local calendar day ("YYYY-MM-DD") starts in a timezone. */
export function startOfDay(key: string, tz: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  const guess = new Date(Date.UTC(y!, m! - 1, d!));
  const off = tzOffset(guess, tz);
  const first = new Date(guess.getTime() - off);
  // Correct once for DST edges.
  const off2 = tzOffset(first, tz);
  return off2 === off ? first : new Date(guess.getTime() - off2);
}

export function addDaysKey(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}

const isKey = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/**
 * Resolve ?range=&from=&to= into concrete instants. Unknown input falls back
 * to the last 30 days. Ranges end at the end of today (local), so today is
 * included and partial.
 */
export function resolveRange(params: { range?: string; from?: string; to?: string }, tz: string, now = new Date()): DateRange {
  const today = dayKey(now, tz);
  const endKey = addDaysKey(today, 1);
  let key: RangeKey = (['7d', '30d', '90d', '12m', 'custom'] as const).find((k) => k === params.range) ?? '30d';
  let startKey: string;
  let stopKey = endKey;

  if (key === 'custom' && isKey(params.from) && isKey(params.to)) {
    let a = params.from!;
    let b = params.to!;
    if (a > b) [a, b] = [b, a];
    startKey = a;
    stopKey = addDaysKey(b, 1);
    if (stopKey > endKey) stopKey = endKey;
    if (startKey >= stopKey) startKey = addDaysKey(stopKey, -1);
  } else {
    if (key === 'custom') key = '30d';
    const n = key === '7d' ? 7 : key === '90d' ? 90 : key === '12m' ? 365 : 30;
    startKey = addDaysKey(endKey, -n);
  }

  let days = Math.round((Date.parse(stopKey) - Date.parse(startKey)) / DAY);
  if (days > MAX_DAYS) { startKey = addDaysKey(stopKey, -MAX_DAYS); days = MAX_DAYS; }
  const prevStartKey = addDaysKey(startKey, -days);
  const label = key === 'custom'
    ? `${fmtDay(startKey)} – ${fmtDay(addDaysKey(stopKey, -1))}`
    : RANGE_OPTIONS.find((o) => o.key === key)!.label;

  return {
    key,
    start: startOfDay(startKey, tz),
    end: startOfDay(stopKey, tz),
    prevStart: startOfDay(prevStartKey, tz),
    prevEnd: startOfDay(startKey, tz),
    days,
    label,
  };
}

/** "12 Mar" for a day key. */
export function fmtDay(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Every day key in [start, end), in a timezone. */
export function dayKeys(start: Date, end: Date, tz: string): string[] {
  const out: string[] = [];
  let k = dayKey(start, tz);
  const stop = dayKey(new Date(end.getTime() - 1), tz);
  for (let i = 0; i < MAX_DAYS + 1 && k <= stop; i++) { out.push(k); k = addDaysKey(k, 1); }
  return out;
}

/** Fill gaps so every day in the range has a row (zeros where nothing happened). */
export function fillSeries<T extends { day: string }>(keys: string[], rows: T[], empty: (day: string) => T): T[] {
  const by = new Map(rows.map((r) => [r.day, r]));
  return keys.map((k) => by.get(k) ?? empty(k));
}

/** A handful of evenly spaced x-axis labels for a series of day keys. */
export function axisLabels(keys: string[], count = 6): string[] {
  if (keys.length <= count) return keys.map(fmtDay);
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(fmtDay(keys[Math.round((i * (keys.length - 1)) / (count - 1))]!));
  return out;
}

/** Percent change, or null with no baseline. */
export function pctChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / previous) * 100;
}
