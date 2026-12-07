import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { useE2eDatabase } from './env';

/**
 * Live check of competitor ad tracking: reads a real brand's ads from the
 * public Meta Ad Library with a real browser, writes them to a throwaway
 * database, and runs the analysis + brief pipeline. Only Claude's answer is
 * stubbed (the request it receives, including the downloaded creative, is
 * checked). Network-dependent, so opt-in: LIVE_ADLIB=1.
 */
const LIVE = process.env.LIVE_ADLIB === '1';
const dbName = useE2eDatabase();
const PAGE_ID = process.env.LIVE_ADLIB_PAGE ?? '619181354927737'; // Mamaearth

const REAL_AI = process.env.LIVE_CLAUDE === '1';
const claudeCalls: Array<{ prompt: unknown }> = [];
vi.mock('@/lib/ai/claude', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai/claude')>()),
  aiAvailable: async () => true,
  generateStructured: async (ws: string, opts: { prompt: unknown; system: string }) => {
    claudeCalls.push({ prompt: opts.prompt });
    // LIVE_CLAUDE=1 sends the real request (uses ANTHROPIC_API_KEY); otherwise only the request is checked.
    if (REAL_AI) return (await importOriginal<typeof import('@/lib/ai/claude')>()).generateStructured(ws, opts as never);
    if (opts.system.includes('weekly competitor brief')) {
      return { headline: 'Stub headline', sections: [], moves: [] };
    }
    return {
      hook: 'Stub hook', angle: 'offer', offer: { kind: 'percent_off', text: 'Flat 30% off', percent: 30 },
      product: null, audience: 'stub', whyItWorks: 'stub', counterIdea: 'stub', language: 'English',
    };
  },
}));

let mongoose: typeof import('mongoose').default;
let competitorId: string;
let ws: string;

beforeAll(async () => {
  if (!LIVE) return;
  const { dbConnect } = await import('@/lib/db');
  mongoose = await dbConnect();
  expect(mongoose.connection.db!.databaseName).toBe(dbName);
  const Workspace = (await import('@/models/Workspace')).default;
  const Competitor = (await import('@/models/Competitor')).default;
  const w = await Workspace.create({ name: 'E2E Brand' });
  ws = String(w._id);
  const c = await Competitor.create({ workspaceId: w._id, name: 'Mamaearth', domain: 'mamaearth.in', status: 'ok', metaPageId: PAGE_ID, metaPageName: 'Mamaearth', ads: { status: 'pending' } });
  competitorId = String(c._id);
}, 60_000);

afterAll(async () => {
  if (!LIVE) return;
  if (mongoose?.connection.db && mongoose.connection.db.databaseName === dbName && dbName.startsWith('kartos_e2e_')) await mongoose.connection.db.dropDatabase();
  await mongoose?.disconnect();
});

describe.skipIf(!LIVE)('competitor Meta ads (live Ad Library)', () => {
  it('reads the page’s active ads, stores them and analyses the longest-running', async () => {
    const { syncCompetitorAds } = await import('@/lib/competitors/ads');
    const r = await syncCompetitorAds(competitorId);
    console.log('[live] sync', r);
    expect(r.active).toBeGreaterThan(10);

    const CompetitorAd = (await import('@/models/CompetitorAd')).default;
    const ads = await CompetitorAd.find({ competitorId }).lean();
    expect(ads.length).toBe(r.active);
    expect(ads.every((a) => a.pageId === PAGE_ID && a.active && a.startedAt)).toBe(true);
    expect(ads.filter((a) => a.images.length || a.videoPreview).length).toBeGreaterThan(ads.length * 0.8);

    // Analysis ran on the longest-running ads, with the creative downloaded and attached.
    const analysed = ads.filter((a) => a.analyzedAt);
    expect(analysed.length).toBe(Math.min(15, ads.length));
    const withImage = claudeCalls.filter((c) => Array.isArray(c.prompt) && (c.prompt as Array<{ type: string }>)[0]?.type === 'image');
    console.log('[live] analysis calls', claudeCalls.length, 'with creative attached', withImage.length);
    expect(withImage.length).toBeGreaterThan(claudeCalls.length * 0.7);
    const oldestUnanalysed = ads.filter((a) => !a.analyzedAt).map((a) => a.startedAt!.getTime());
    const newestAnalysed = Math.max(...analysed.map((a) => a.startedAt!.getTime()));
    if (oldestUnanalysed.length) expect(newestAnalysed).toBeLessThanOrEqual(Math.min(...oldestUnanalysed));
  }, 240_000);

  it('a second read adds nothing new and keeps ads active', async () => {
    const { syncCompetitorAds } = await import('@/lib/competitors/ads');
    const r = await syncCompetitorAds(competitorId);
    console.log('[live] resync', r);
    expect(r.added).toBeLessThanOrEqual(3); // a brand may launch an ad between two reads
    const Competitor = (await import('@/models/Competitor')).default;
    const c = await Competitor.findById(competitorId).lean();
    expect(c?.ads?.status).toBe('ok');
  }, 240_000);

  it('writes a weekly brief from the stored facts', async () => {
    const { generateWeeklyBrief } = await import('@/lib/competitors/brief');
    const b = await generateWeeklyBrief(ws);
    expect(b).not.toBeNull();
    expect(b!.sections[0]!.name).toBe('Mamaearth');
    console.log('[live] brief facts', b!.sections[0]!.facts, 'quiet', b!.quiet);
    if (REAL_AI) {
      console.log('[live] brief headline:', b!.headline);
      const CompetitorAd = (await import('@/models/CompetitorAd')).default;
      const sample = await CompetitorAd.find({ competitorId, analyzedAt: { $ne: null } }).sort({ startedAt: 1 }).limit(4).lean();
      for (const a of sample) console.log('[live] ad', a.adArchiveId, a.format, a.startedAt?.toISOString().slice(0, 10), JSON.stringify(a.analysis));
    }
  }, 60_000);
});
