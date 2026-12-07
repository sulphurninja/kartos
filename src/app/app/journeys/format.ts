/** Small display helpers shared by the Engage pages. Pure. */

export function timeAgo(d?: Date | string | null, now = Date.now()): string {
  if (!d) return '';
  const s = Math.round((now - new Date(d).getTime()) / 1000);
  if (s < 0) return inFuture(-s);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 30 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function inFuture(s: number): string {
  if (s < 3600) return `in ${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `in ${Math.round(s / 3600)}h`;
  return `in ${Math.round(s / 86400)}d`;
}

export function dateTime(d: Date | string | undefined | null, timeZone = 'Asia/Kolkata'): string {
  if (!d) return '';
  return new Date(d).toLocaleString('en-IN', { timeZone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(n / d < 0.1 ? 1 : 0)}%` : '—');
