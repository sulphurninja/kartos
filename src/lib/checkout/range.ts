/** Date-range and time helpers shared by the Convert pages. Pure. */

export const RANGES = [
  { id: '7d', label: '7 days', days: 7 },
  { id: '30d', label: '30 days', days: 30 },
  { id: '90d', label: '90 days', days: 90 },
] as const;
export type RangeId = (typeof RANGES)[number]['id'];

export function parseRange(raw: string | undefined, fallback: RangeId = '30d') {
  const r = RANGES.find((x) => x.id === raw) ?? RANGES.find((x) => x.id === fallback)!;
  return { ...r, from: new Date(Date.now() - r.days * 86_400_000) };
}

/** "4 min ago", "3 h ago", "2 d ago", else a short date. */
export function ago(d: Date | string | undefined | null, now = Date.now()): string {
  if (!d) return '';
  const t = typeof d === 'string' ? new Date(d).getTime() : d.getTime();
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)} d ago`;
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
}

export function dateTime(d: Date | string | undefined | null): string {
  if (!d) return '';
  return new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}

/** Percentage with one decimal under 10%, whole above. "–" when there is no base. */
export function pct(n: number, d: number): string {
  if (!d) return '–';
  const v = (n / d) * 100;
  return v < 10 ? `${v.toFixed(1)}%` : `${Math.round(v)}%`;
}

/** Build a query string, dropping empty values. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}
