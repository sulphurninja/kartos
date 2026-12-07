/**
 * In-process scheduler for self-hosted and local runs. Set JOBS_INTERNAL=1
 * (on by default in development) to tick every minute without an external
 * cron. On serverless hosts leave it off and call /api/cron/tick instead.
 *
 * The import sits inside the NEXT_RUNTIME check so it is compiled out of
 * the Edge bundle (an early return is not enough for the bundler).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startTicker } = await import('./instrumentation-node');
    startTicker();
  }
}
