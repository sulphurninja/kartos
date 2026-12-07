import 'server-only';
import { dbConnect } from '@/lib/db';

/**
 * Background work, run by `POST /api/cron/tick` (every minute from an
 * external cron or Vercel Cron) or by the in-process ticker in
 * instrumentation.ts when JOBS_INTERNAL=1. Each job is idempotent and
 * bounded, so overlapping ticks are safe.
 */
export interface Job { name: string; everyMinutes: number; run: () => Promise<string | void> }


async function registry(): Promise<Job[]> {
  const [automation, checkout, campaigns, competitors, ads, studio, cod, loyalty, competitorAds, briefs, suggestions] = await Promise.all([
    import('@/lib/automation/engine'),
    import('@/lib/checkout/abandon'),
    import('@/lib/campaigns/sender'),
    import('@/lib/competitors/tracker'),
    import('@/lib/ads/meta'),
    import('@/lib/studio/jobs'),
    import('@/lib/cod/jobs'),
    import('@/lib/loyalty/ledger'),
    import('@/lib/competitors/ads'),
    import('@/lib/competitors/brief'),
    import('@/lib/competitors/suggest'),
  ]);
  return [
    { name: 'checkouts.abandon', everyMinutes: 1, run: checkout.markAbandonedCheckouts },
    { name: 'automations.advance', everyMinutes: 1, run: automation.advanceDueRuns },
    { name: 'automations.scheduled', everyMinutes: 60, run: automation.enqueueScheduledTriggers },
    { name: 'campaigns.send', everyMinutes: 1, run: campaigns.sendDueCampaigns },
    { name: 'cod.expire', everyMinutes: 15, run: cod.expireUnconfirmedCod },
    { name: 'studio.poll', everyMinutes: 1, run: studio.pollCreativeJobs },
    { name: 'ads.sync', everyMinutes: 60, run: ads.syncAllAdAccounts },
    { name: 'competitors.check', everyMinutes: 360, run: competitors.checkAllCompetitors },
    { name: 'competitors.ads', everyMinutes: 60, run: competitorAds.syncAllCompetitorAds },
    { name: 'competitors.brief', everyMinutes: 360, run: briefs.generateDueBriefs },
    { name: 'competitors.suggest', everyMinutes: 720, run: suggestions.refreshDueSuggestions },
    { name: 'loyalty.expire', everyMinutes: 1440, run: () => loyalty.expireLoyaltyPoints(undefined, 500) },
  ];
}

/**
 * Claim a job atomically in Mongo, so several instances (or overlapping
 * ticks) never run the same job twice in one interval.
 */
async function claim(name: string, everyMinutes: number, force: boolean): Promise<boolean> {
  const conn = await dbConnect();
  const col = conn.connection.collection<{ _id: string; lastRunAt: Date }>('jobstates');
  const now = new Date();
  const cutoff = new Date(now.getTime() - everyMinutes * 60_000 + 5_000);
  try {
    const res = await col.findOneAndUpdate(
      force ? { _id: name } : { _id: name, lastRunAt: { $lt: cutoff } },
      { $set: { lastRunAt: now } },
      { upsert: true },
    );
    void res; // matched, inserted or forced: the claim is ours
    return true;
  } catch (err) {
    // Duplicate key on upsert = someone else holds a fresh claim.
    if ((err as { code?: number }).code === 11000) return false;
    throw err;
  }
}

export async function runTick(force?: string): Promise<Record<string, string>> {
  await dbConnect();
  const out: Record<string, string> = {};
  for (const job of await registry()) {
    if (!(await claim(job.name, job.everyMinutes, force === job.name || force === 'all'))) continue;
    const t = Date.now();
    try {
      const r = await job.run();
      out[job.name] = `ok ${Date.now() - t}ms${r ? ` · ${r}` : ''}`;
    } catch (err) {
      out[job.name] = `error: ${err instanceof Error ? err.message : String(err)}`;
      console.error(`[jobs] ${job.name}`, err);
    }
  }
  return out;
}
