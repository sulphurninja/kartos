/**
 * Wall-clock time in a timezone ↔ UTC, without a date library. Pure.
 * "2026-12-08T19:30" in Asia/Kolkata → 2026-12-08T14:00:00Z.
 */

/** Minutes the zone is ahead of UTC at instant `d`. */
export function tzOffsetMinutes(d: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60_000);
}

/** Parse "YYYY-MM-DDTHH:mm" as wall time in `timeZone`. Null when malformed. */
export function zonedToUtc(local: string, timeZone: string): Date | null {
  const m = local.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return null;
  const naive = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  if (Number.isNaN(naive)) return null;
  let t = naive - tzOffsetMinutes(new Date(naive), timeZone) * 60_000;
  // Second pass settles DST edges.
  t = naive - tzOffsetMinutes(new Date(t), timeZone) * 60_000;
  return new Date(t);
}

/** UTC instant → "YYYY-MM-DDTHH:mm" wall time in `timeZone` (for datetime-local inputs). */
export function utcToZonedInput(d: Date, timeZone: string): string {
  const shifted = new Date(d.getTime() + tzOffsetMinutes(d, timeZone) * 60_000);
  return shifted.toISOString().slice(0, 16);
}
