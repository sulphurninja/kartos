import 'server-only';
import mongoose from 'mongoose';
import type { BrowserContext } from 'playwright-core';
import { dbConnect } from '@/lib/db';
import { accountLevelAiError, aiAvailable } from '@/lib/ai/claude';
import Competitor from '@/models/Competitor';
import CompetitorAd from '@/models/CompetitorAd';
import { analyzeAd } from './adinsight';
import { AdLibraryError, adLibraryAvailable, readPageAds, withAdLibrary } from './adlibrary/browser';

/**
 * Competitor ads (job hourly; each competitor is due once a day, plus
 * "Check ads now"). Reads the active ads of the competitor's Facebook page
 * from the Meta Ad Library, upserts them, marks ads that disappeared from a
 * complete list as ended, then has Claude analyse the ones not read yet,
 * longest-running first (those are the likely winners).
 */
const DAY = 86_400_000;
const NEXT_MS = DAY - 20 * 60_000;
const MAX_ADS = 150;
const ANALYSE_PER_RUN = 15;
const MAX_PER_TICK = 6;

export interface AdSyncResult { active: number; added: number; ended: number; analysed: number; total?: number; complete: boolean }

export async function syncCompetitorAds(id: string | mongoose.Types.ObjectId, ctx?: BrowserContext): Promise<AdSyncResult> {
  if (!ctx) return withAdLibrary((c) => syncCompetitorAds(id, c));
  await dbConnect();
  const c = await Competitor.findById(id).select('workspaceId name metaPageId ads').lean();
  if (!c) throw new Error('Competitor not found');
  if (!c.metaPageId) throw new Error('Pick their Facebook page first.');
  const now = new Date();
  try {
    const res = await readPageAds(ctx, c.metaPageId, { max: MAX_ADS });
    const ids = res.ads.map((a) => a.adArchiveId);
    let added = 0;
    if (res.ads.length) {
      const bulk = await CompetitorAd.bulkWrite(res.ads.map((a) => ({
        updateOne: {
          filter: { competitorId: c._id, adArchiveId: a.adArchiveId },
          update: {
            $set: {
              pageId: a.pageId, active: true, startedAt: a.startedAt, platforms: a.platforms, format: a.format, variants: a.variants,
              body: a.body, title: a.title, cta: a.cta, linkUrl: a.linkUrl, caption: a.caption, images: a.images,
              videoPreview: a.videoPreview, videoUrl: a.videoUrl, cards: a.cards, lastSeenAt: now,
            },
            $unset: { endedAt: 1 },
            $setOnInsert: { workspaceId: c.workspaceId, competitorId: c._id, adArchiveId: a.adArchiveId, firstSeenAt: now },
          },
          upsert: true,
        },
      })), { ordered: false });
      added = bulk.upsertedCount;
    }
    // Only a complete list proves an ad stopped; a capped list just did not reach it.
    const ended = res.complete
      ? (await CompetitorAd.updateMany({ competitorId: c._id, active: true, adArchiveId: { $nin: ids } }, { $set: { active: false, endedAt: now } })).modifiedCount
      : 0;
    await Competitor.updateOne({ _id: c._id }, {
      $set: {
        'ads.status': 'ok', 'ads.checkedAt': now, 'ads.successAt': now, 'ads.nextAt': new Date(now.getTime() + NEXT_MS),
        'ads.failures': 0, 'ads.activeTotal': res.total ?? res.ads.length, 'ads.complete': res.complete,
      },
      $unset: { 'ads.error': 1 },
    });
    const analysed = await analysePending(String(c.workspaceId), c._id, c.name);
    return { active: res.ads.length, added, ended, analysed, total: res.total, complete: res.complete };
  } catch (err) {
    const failures = (c.ads?.failures ?? 0) + 1;
    const message = err instanceof Error ? err.message : String(err);
    // A CAPTCHA or block means "back off hard"; other failures retry sooner.
    const base = err instanceof AdLibraryError && (err.code === 'captcha' || err.code === 'blocked') ? DAY : 3 * 3_600_000;
    await Competitor.updateOne({ _id: c._id }, {
      $set: {
        'ads.status': 'error', 'ads.checkedAt': now, 'ads.error': message, 'ads.failures': failures,
        'ads.nextAt': new Date(now.getTime() + Math.min(base * 2 ** (failures - 1), 3 * DAY)),
      },
    });
    throw err;
  }
}

/** Analyse active ads Claude has not read yet, longest-running first. Returns how many were done. */
export async function analysePending(workspaceId: string, competitorId: mongoose.Types.ObjectId, brand: string, limit = ANALYSE_PER_RUN): Promise<number> {
  if (!(await aiAvailable(workspaceId))) return 0;
  const pending = await CompetitorAd.find({ competitorId, active: true, analyzedAt: null, analysisError: null })
    .sort({ startedAt: 1 }).limit(limit).lean();
  let done = 0;
  for (const ad of pending) {
    try {
      const analysis = await analyzeAd(workspaceId, brand, ad);
      await CompetitorAd.updateOne({ _id: ad._id }, { $set: { analysis, analyzedAt: new Date() } });
      done++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (accountLevelAiError(err)) {
        // Billing, auth, rate limits, outages: not this ad's fault. Leave the ads pending and say why.
        await Competitor.updateOne({ _id: competitorId }, { $set: { 'ads.aiError': aiMessage(err, message) } });
        break;
      }
      await CompetitorAd.updateOne({ _id: ad._id }, { $set: { analysisError: message.slice(0, 300) } });
    }
  }
  if (done) await Competitor.updateOne({ _id: competitorId }, { $unset: { 'ads.aiError': 1 } });
  return done;
}

function aiMessage(err: unknown, message: string): string {
  if (/credit balance|billing|quota/i.test(message)) return 'Ads could not be analysed: the AI account is out of credit. Top it up, and analysis resumes on the next check.';
  if (/api key|401|not set up/i.test(message)) return 'Ads could not be analysed: the AI key was rejected. Check Integrations → Claude, or the platform OpenAI key.';
  return `AI analysis is unavailable right now (${message.slice(0, 120)}). It resumes on the next check.`;
}

/** Cron: competitors whose ads are due, one shared browser, a pause between pages. */
export async function syncAllCompetitorAds(): Promise<string> {
  if (!adLibraryAvailable()) return 'skipped: no browser for the Ad Library';
  await dbConnect();
  const now = new Date();
  const due = await Competitor.find({
    metaPageId: { $nin: [null, ''] },
    $or: [{ 'ads.nextAt': null }, { 'ads.nextAt': { $lte: now } }],
  }).select('_id').sort({ 'ads.nextAt': 1 }).limit(MAX_PER_TICK).lean();
  if (!due.length) return 'nothing due';
  let ok = 0;
  let failed = 0;
  await withAdLibrary(async (ctx) => {
    for (const [i, c] of due.entries()) {
      if (i > 0) await new Promise((r) => setTimeout(r, 6_000 + Math.random() * 6_000));
      try { await syncCompetitorAds(c._id, ctx); ok++; } catch (err) {
        failed++;
        // Meta is asking for a CAPTCHA: stop this round instead of pushing on.
        if (err instanceof AdLibraryError && err.code === 'captcha') break;
      }
    }
  });
  return `${ok} synced, ${failed} failed`;
}
