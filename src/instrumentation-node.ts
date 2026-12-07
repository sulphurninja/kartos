/**
 * Node-only half of instrumentation.ts: the in-process job ticker. Kept in
 * its own file so the Edge bundle of instrumentation never pulls in the job
 * registry (and with it fs, Mongo and the Ad Library browser).
 */
export function startTicker() {
  const on = process.env.JOBS_INTERNAL ? process.env.JOBS_INTERNAL === '1' : process.env.NODE_ENV === 'development';
  if (!on || !process.env.MONGODB_URI) return;
  const g = globalThis as unknown as { __ticker?: NodeJS.Timeout };
  if (g.__ticker) return;
  const tick = async () => {
    const { runTick } = await import('@/lib/jobs');
    await runTick();
  };
  const safe = () => tick().catch((err) => console.error('[ticker]', err));
  g.__ticker = setInterval(safe, 60_000);
  setTimeout(safe, 10_000);
}
