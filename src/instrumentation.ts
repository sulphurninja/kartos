/**
 * In-process scheduler for self-hosted and local runs. Set JOBS_INTERNAL=1
 * (on by default in development) to tick every minute without an external
 * cron. On serverless hosts leave it off and call /api/cron/tick instead.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const on = process.env.JOBS_INTERNAL ? process.env.JOBS_INTERNAL === '1' : process.env.NODE_ENV === 'development';
  if (!on || !process.env.MONGODB_URI) return;
  const g = globalThis as unknown as { __ticker?: NodeJS.Timeout };
  if (g.__ticker) return;
  const { runTick } = await import('@/lib/jobs');
  const tick = () => runTick().catch((err) => console.error('[ticker]', err));
  g.__ticker = setInterval(tick, 60_000);
  setTimeout(tick, 10_000);
}
