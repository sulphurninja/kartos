import 'server-only';
import mongoose from 'mongoose';
import { z } from 'zod';
import { dbConnect } from '@/lib/db';
import { aiAvailable, generateStructured } from '@/lib/ai/claude';
import { getSettings } from '@/lib/settings';
import { formatInr } from '@/lib/format';
import Competitor from '@/models/Competitor';
import CompetitorAd from '@/models/CompetitorAd';
import CompetitorBrief, { type BriefSection, type ICompetitorBrief } from '@/models/CompetitorBrief';
import CompetitorEvent from '@/models/CompetitorEvent';
import Workspace from '@/models/Workspace';
import { WINNER_DAYS } from './adlibrary/parse';

/**
 * Weekly competitor brief. Facts are gathered from our own records (ads
 * launched/stopped per Meta's dates and our checks, winners, offers in
 * active ads, catalogue events); Claude only writes the summary and moves
 * from those facts. A week with no changes is saved as a quiet brief
 * without calling the AI.
 */
const DAY = 86_400_000;

const Out = z.object({
  headline: z.string().describe('One sentence: the single most important competitor move this week.'),
  sections: z.array(z.object({
    competitorId: z.string(),
    summary: z.string().describe('2–3 sentences on what this competitor did and what it signals. Only facts given.'),
  })),
  moves: z.array(z.object({
    title: z.string().describe('An action for our brand, imperative, under 10 words.'),
    detail: z.string().describe('Why, and how, in 1–2 sentences, tied to a specific fact.'),
    competitorId: z.string().nullable(),
    adId: z.string().nullable().describe('The id of the competitor ad this move answers, if any, exactly as given.'),
  })).max(5),
});

type Facts = BriefSection['facts'] & { lines: string[] };

async function gather(ws: mongoose.Types.ObjectId, since: Date, now: Date) {
  const competitors = await Competitor.find({ workspaceId: ws }).select('name domain metaPageId').lean();
  const winnerBefore = new Date(now.getTime() - WINNER_DAYS * DAY);
  const out: Array<{ id: string; name: string; facts: Facts; adIds: Set<string> }> = [];
  for (const c of competitors) {
    const [launched, stopped, winners, active, events] = await Promise.all([
      CompetitorAd.find({ competitorId: c._id, startedAt: { $gte: since } }).sort({ variants: -1 }).limit(12).lean(),
      CompetitorAd.find({ competitorId: c._id, endedAt: { $gte: since } }).limit(12).lean(),
      CompetitorAd.find({ competitorId: c._id, active: true, startedAt: { $lte: winnerBefore } }).sort({ startedAt: 1 }).limit(5).lean(),
      CompetitorAd.find({ competitorId: c._id, active: true, 'analysis.offer.kind': { $nin: [null, 'none'] } }).select('analysis.offer').lean(),
      CompetitorEvent.find({ competitorId: c._id, at: { $gte: since } }).sort({ at: -1 }).limit(25).lean(),
    ]);
    const offers = [...new Set(active.map((a) => a.analysis?.offer?.text).filter((t): t is string => !!t))].slice(0, 8);
    const adIds = new Set<string>();
    const lines: string[] = [];
    const adLine = (a: (typeof launched)[number], prefix: string) => {
      adIds.add(String(a._id));
      const an = a.analysis;
      const days = a.startedAt ? Math.floor(((a.endedAt ?? now).getTime() - a.startedAt.getTime()) / DAY) : undefined;
      return `${prefix} [ad ${String(a._id)}] ${a.format}${days != null ? `, ${days} days` : ''}${a.variants > 1 ? `, ${a.variants} variants` : ''}: ${an ? `hook "${an.hook}", angle ${an.angle}${an.offer.text ? `, offer "${an.offer.text}"` : ''}` : `copy "${(a.body ?? a.title ?? '').slice(0, 140)}"`}`;
    };
    for (const a of launched) lines.push(adLine(a, 'Launched'));
    for (const a of stopped) lines.push(adLine(a, 'Stopped'));
    for (const a of winners) lines.push(adLine(a, 'Still running (likely winner)'));
    if (offers.length) lines.push(`Offers in their active ads: ${offers.join(' | ')}`);
    for (const e of events) {
      const price = e.after != null ? ` ${e.before != null ? `${formatInr(e.before)} → ` : ''}${formatInr(e.after)}` : '';
      lines.push(`Catalogue: ${e.kind.replace(/_/g, ' ')} "${e.title}"${price}`);
    }
    out.push({
      id: String(c._id), name: c.name, adIds,
      facts: { launched: launched.length, stopped: stopped.length, winners: winners.length, offers, catalogChanges: events.length, lines },
    });
  }
  return out;
}

export async function generateWeeklyBrief(workspaceId: string): Promise<ICompetitorBrief | null> {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const now = new Date();
  const since = new Date(now.getTime() - 7 * DAY);
  const data = await gather(ws, since, now);
  if (!data.length) return null;

  const strip = (f: Facts): BriefSection['facts'] => ({ launched: f.launched, stopped: f.stopped, winners: f.winners, offers: f.offers, catalogChanges: f.catalogChanges });
  const changed = data.filter((d) => d.facts.launched || d.facts.stopped || d.facts.catalogChanges);
  const base = { workspaceId: ws, periodStart: since, periodEnd: now };

  if (!changed.length || !(await aiAvailable(workspaceId))) {
    return CompetitorBrief.create({
      ...base,
      quiet: !changed.length,
      headline: changed.length
        ? `${changed.length} competitor${changed.length === 1 ? '' : 's'} made changes this week. Connect AI for the written brief.`
        : 'A quiet week: no new ads, stopped ads or catalogue changes from your competitors.',
      sections: data.map((d) => ({ competitorId: d.id, name: d.name, summary: '', facts: strip(d.facts) })),
      moves: [],
    });
  }

  const [settings, workspace] = await Promise.all([getSettings(workspaceId), Workspace.findById(ws).select('name').lean()]);
  const prompt = [
    `Our brand: ${workspace?.name ?? 'our brand'}${settings.brand?.usp ? `. USP: ${settings.brand.usp}` : ''}${settings.brand?.audience ? `. Audience: ${settings.brand.audience}` : ''}.`,
    `Period: ${since.toISOString().slice(0, 10)} to ${now.toISOString().slice(0, 10)}.`,
    '',
    ...data.map((d) => [`## ${d.name} [competitor ${d.id}]`, ...(d.facts.lines.length ? d.facts.lines : ['No changes this week.'])].join('\n')),
  ].join('\n');
  const out = await generateStructured(workspaceId, {
    system: `You write a weekly competitor brief for an Indian D2C brand's founder and growth team.
Use only the facts provided. Never invent numbers, ads or offers. Prefer the moves with the clearest evidence: long-running ads (proven winners), new offers, price cuts and launches.
Moves are concrete things our brand can do this week: an ad to make, an offer to answer, a price to review. Reference the competitor and ad ids exactly as given.`,
    prompt,
    schema: Out,
    effort: 'medium',
    maxTokens: 4000,
  });

  const valid = new Map(data.map((d) => [d.id, d]));
  const summaries = new Map(out.sections.filter((s) => valid.has(s.competitorId)).map((s) => [s.competitorId, s.summary]));
  return CompetitorBrief.create({
    ...base,
    quiet: false,
    headline: out.headline,
    sections: data.map((d) => ({ competitorId: d.id, name: d.name, summary: summaries.get(d.id) ?? '', facts: strip(d.facts) })),
    moves: out.moves.map((m) => {
      const c = m.competitorId ? valid.get(m.competitorId) : undefined;
      return { title: m.title, detail: m.detail, competitorId: c?.id, adId: c && m.adId && c.adIds.has(m.adId) ? m.adId : undefined };
    }),
  });
}

/** Cron: one brief per workspace with competitors, at most every 7 days. */
export async function generateDueBriefs(): Promise<string> {
  await dbConnect();
  const cutoff = new Date(Date.now() - 7 * DAY + 3_600_000);
  const workspaces = await Competitor.distinct('workspaceId');
  let made = 0;
  for (const ws of workspaces) {
    const last = await CompetitorBrief.findOne({ workspaceId: ws }).sort({ createdAt: -1 }).select('createdAt').lean();
    if (last && last.createdAt > cutoff) continue;
    try { if (await generateWeeklyBrief(String(ws))) made++; } catch (err) { console.error('[brief]', String(ws), err); }
  }
  return `${made} brief${made === 1 ? '' : 's'}`;
}
