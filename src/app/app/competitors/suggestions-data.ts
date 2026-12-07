import 'server-only';
import { after } from 'next/server';
import mongoose from 'mongoose';
import CompetitorSuggestion from '@/models/CompetitorSuggestion';
import { brandProfile, suggestCompetitors, SUGGEST_EVERY_DAYS } from '@/lib/competitors/suggest';
import { getSettings } from '@/lib/settings';
import type { SuggestionView } from './SuggestedCompetitors';

/**
 * Suggestions for the competitors page. Opening the page is what starts the
 * first scan (and a weekly refresh), so a merchant never has to ask for it.
 * The claim on the row is atomic, so two open tabs start one scan.
 */
export async function loadSuggestions(workspaceId: string, aiReady: boolean) {
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const [row, profile, settings] = await Promise.all([
    CompetitorSuggestion.findOne({ workspaceId: ws }).lean(),
    brandProfile(workspaceId),
    getSettings(workspaceId),
  ]);
  let status: 'idle' | 'running' | 'ready' | 'failed' = row?.status ?? 'idle';

  if (aiReady && profile) {
    const now = Date.now();
    const stale = new Date(now - SUGGEST_EVERY_DAYS * 86_400_000);
    const stuck = new Date(now - 15 * 60_000);
    try {
      const claimed = await CompetitorSuggestion.updateOne(
        {
          workspaceId: ws,
          $or: [
            { status: { $ne: 'running' }, $or: [{ finishedAt: { $exists: false } }, { finishedAt: { $lt: stale } }] },
            { status: 'running', startedAt: { $lt: stuck } },
          ],
        },
        { $set: { status: 'running', startedAt: new Date() } },
      );
      if (!claimed.matchedCount && !row) {
        await CompetitorSuggestion.create({ workspaceId: ws, status: 'running', startedAt: new Date(), items: [], dismissed: [] });
        status = 'running';
        after(async () => { await suggestCompetitors(workspaceId); });
      } else if (claimed.modifiedCount) {
        status = 'running';
        after(async () => { await suggestCompetitors(workspaceId); });
      }
    } catch {
      // Another request created the row first: that request runs the scan.
    }
  }

  return {
    status,
    items: (row?.items ?? []) as SuggestionView[],
    error: row?.error,
    needsCategory: !profile,
    category: settings.brand?.category,
  };
}
