'use server';

import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import mongoose from 'mongoose';
import { z } from 'zod';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { audit } from '@/lib/audit';
import { normaliseDomain } from '@/lib/competitors/diff';
import { probeStore } from '@/lib/competitors/storefront';
import { checkCompetitor } from '@/lib/competitors/tracker';
import Competitor from '@/models/Competitor';
import CompetitorEvent from '@/models/CompetitorEvent';
import CompetitorAd from '@/models/CompetitorAd';

const MAX_COMPETITORS = 25;

const AddInput = z.object({
  url: z.string().trim().min(3, 'Enter the store’s web address.').max(300),
  name: z.string().trim().max(80).optional(),
  metaPage: z.string().trim().max(120).optional(),
});

/** Create a competitor after proving it serves a Shopify product feed; the first full check runs right after. */
async function createCompetitor(ctx: Awaited<ReturnType<typeof requireWorkspace>>, url: string, givenName?: string, metaPage?: string) {
  const domain = normaliseDomain(url);
  const count = await Competitor.countDocuments({ workspaceId: ctx.ws });
  if (count >= MAX_COMPETITORS) throw new Error(`You can track up to ${MAX_COMPETITORS} competitors. Remove one first.`);
  if (await Competitor.exists({ workspaceId: ctx.ws, domain })) throw new Error(`${domain} is already tracked.`);

  await probeStore(domain); // throws a merchant-readable error when it isn't a Shopify store

  const name = givenName || domain.replace(/^www\./, '').split('.')[0]!.replace(/[-_]/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
  const c = await Competitor.create({ workspaceId: ctx.ws, name, domain, metaPage, platform: 'shopify', status: 'pending', createdBy: new mongoose.Types.ObjectId(ctx.userId) });
  await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'competitor.added', name, domain);
  after(async () => { try { await checkCompetitor(c._id); } catch (err) { console.error('[competitors] first check', domain, err); } });
  return c;
}

/** Add a competitor after proving it serves a Shopify product feed. The first full check runs right after. */
export async function addCompetitor(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const parsed = AddInput.safeParse({ url: fd.get('url') ?? '', name: fd.get('name') || undefined, metaPage: fd.get('metaPage') || undefined });
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the form.' };
    const c = await createCompetitor(ctx, parsed.data.url, parsed.data.name, parsed.data.metaPage);
    revalidatePath('/app/competitors');
    return { ok: true, message: `Tracking ${c.name}. The first catalogue snapshot takes a minute.` };
  });
}

/* ── Suggested competitors ──────────────────────────────────────── */

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Link a new competitor's Facebook page by itself, but only when exactly one
 * advertiser in the Ad Library carries the brand's name. Anything less
 * certain is left for the merchant to pick.
 */
async function autoLinkMetaPage(id: mongoose.Types.ObjectId, name: string, domain: string) {
  const { adLibraryAvailable, withAdLibrary, searchAdvertisers } = await import('@/lib/competitors/adlibrary/browser');
  if (!adLibraryAvailable()) return;
  const want = [squash(name), squash(domain.split('.')[0]!)];
  const found = await withAdLibrary((b) => searchAdvertisers(b, name));
  const exact = found.filter((p) => want.includes(squash(p.pageName)));
  if (exact.length !== 1) return;
  const p = exact[0]!;
  const updated = await Competitor.updateOne({ _id: id, metaPageId: { $exists: false } }, {
    $set: { metaPageId: p.pageId, metaPageName: p.pageName, metaPagePicture: p.picture, metaPage: p.pageName, ads: { status: 'pending', failures: 0 } },
  });
  if (!updated.modifiedCount) return;
  const { syncCompetitorAds } = await import('@/lib/competitors/ads');
  await syncCompetitorAds(id);
}

export async function trackSuggested(domain: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const CompetitorSuggestion = (await import('@/models/CompetitorSuggestion')).default;
    const s = await CompetitorSuggestion.findOne({ workspaceId: ctx.ws }).select('items').lean();
    const item = s?.items.find((i) => i.domain === domain);
    if (!item) return { ok: false, error: 'That suggestion is no longer available.' };
    let c;
    try { c = await createCompetitor(ctx, item.domain, item.name); } catch (err) {
      // Many stores only answer on www.
      if (item.domain.startsWith('www.')) throw err;
      c = await createCompetitor(ctx, `www.${item.domain}`, item.name);
    }
    await CompetitorSuggestion.updateOne({ workspaceId: ctx.ws }, { $pull: { items: { domain } } });
    const cid = c._id;
    after(async () => { try { await autoLinkMetaPage(cid, item.name, item.domain); } catch (err) { console.error('[competitors] auto-link meta page', item.domain, err); } });
    revalidatePath('/app/competitors');
    return { ok: true, message: `Tracking ${item.name}. Catalogue and Meta ads are being read now.` };
  });
}

export async function dismissSuggestion(domain: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const CompetitorSuggestion = (await import('@/models/CompetitorSuggestion')).default;
    await CompetitorSuggestion.updateOne({ workspaceId: ctx.ws }, { $pull: { items: { domain } }, $addToSet: { dismissed: domain } });
    revalidatePath('/app/competitors');
    return { ok: true };
  });
}

/** Find competitors now. An optional category is saved as what the brand sells, for this and future runs. */
export async function findCompetitors(fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const category = String(fd.get('category') ?? '').trim().slice(0, 200);
    if (category) {
      const { updateSettings } = await import('@/lib/settings');
      await updateSettings(ctx.workspaceId, 'brand', { category });
    }
    const { suggestCompetitors, brandProfile } = await import('@/lib/competitors/suggest');
    if (!(await brandProfile(ctx.workspaceId))) return { ok: false, error: 'Tell us what you sell, e.g. "Ayurvedic skincare for women".' };
    const CompetitorSuggestion = (await import('@/models/CompetitorSuggestion')).default;
    await CompetitorSuggestion.updateOne({ workspaceId: ctx.ws }, { $set: { status: 'running', startedAt: new Date() }, $setOnInsert: { items: [], dismissed: [] } }, { upsert: true });
    after(async () => { await suggestCompetitors(ctx.workspaceId); });
    revalidatePath('/app/competitors');
    return { ok: true, message: 'Looking for your competitors. This takes about a minute.' };
  });
}

async function own(ctx: { ws: mongoose.Types.ObjectId }, id: string) {
  if (!mongoose.isValidObjectId(id)) throw new Error('Competitor not found');
  const c = await Competitor.findOne({ _id: id, workspaceId: ctx.ws }).select('name domain').lean();
  if (!c) throw new Error('Competitor not found');
  return c;
}

export async function checkNow(id: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const c = await own(ctx, id);
    const r = await checkCompetitor(c._id);
    revalidatePath('/app/competitors');
    revalidatePath(`/app/competitors/${id}`);
    return { ok: true, message: `${c.name}: ${r.products.toLocaleString('en-IN')} products, ${r.events} change${r.events === 1 ? '' : 's'} since the last check` };
  });
}

export async function removeCompetitor(id: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const c = await own(ctx, id);
    await Promise.all([
      Competitor.deleteOne({ _id: c._id, workspaceId: ctx.ws }),
      CompetitorEvent.deleteMany({ competitorId: c._id, workspaceId: ctx.ws }),
      CompetitorAd.deleteMany({ competitorId: c._id, workspaceId: ctx.ws }),
    ]);
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'competitor.removed', c.name, c.domain);
    revalidatePath('/app/competitors');
    return { ok: true, message: `Stopped tracking ${c.name}` };
  });
}

const EditInput = z.object({ name: z.string().trim().min(1).max(80), metaPage: z.string().trim().max(120).optional() });

export async function updateCompetitor(id: string, fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const c = await own(ctx, id);
    const parsed = EditInput.safeParse({ name: fd.get('name') ?? '', metaPage: fd.get('metaPage') || undefined });
    if (!parsed.success) return { ok: false, error: 'Give the competitor a name.' };
    await Competitor.updateOne({ _id: c._id, workspaceId: ctx.ws }, { $set: { name: parsed.data.name, metaPage: parsed.data.metaPage ?? '' } });
    revalidatePath('/app/competitors');
    revalidatePath(`/app/competitors/${id}`);
    return { ok: true, message: 'Saved' };
  });
}

/* ── Meta ads ─────────────────────────────────────────────────────── */

export interface PageChoice { pageId: string; pageName: string; picture?: string; likes?: number; ads: number }

/** Search the Ad Library for pages advertising under a name, or read a pasted page link/id. */
export async function findMetaPages(id: string, query: string): Promise<ActionResult<PageChoice[]>> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    await own(ctx, id);
    const q = query.trim().slice(0, 120);
    if (q.length < 2) return { ok: false, error: 'Type their brand name, or paste their Ad Library link.' };
    const { pageIdFrom } = await import('@/lib/competitors/adlibrary/parse');
    const { adLibraryAvailable, readPageAds, searchAdvertisers, withAdLibrary } = await import('@/lib/competitors/adlibrary/browser');
    if (!adLibraryAvailable()) return { ok: false, error: 'This server has no browser to read the Ad Library. Install Chrome, or set BROWSER_WS_ENDPOINT.' };
    const pageId = pageIdFrom(q);
    const choices = await withAdLibrary(async (b) => {
      if (pageId) {
        const r = await readPageAds(b, pageId, { max: 10 });
        const a = r.ads[0];
        return a ? [{ pageId, pageName: a.pageName, picture: a.pagePicture, likes: a.pageLikes, ads: r.total ?? r.ads.length }] : [];
      }
      return searchAdvertisers(b, q);
    });
    if (!choices.length) return { ok: false, error: pageId ? 'That page has no active ads in India right now.' : `No pages are advertising under “${q}” in India right now.` };
    return { ok: true, data: choices };
  });
}

const PageInput = z.object({ pageId: z.string().regex(/^\d{5,20}$/), pageName: z.string().trim().min(1).max(120), picture: z.string().url().max(2000).optional() });

/** Track this page's ads. Switching pages drops the old page's ads. The first sync runs right after. */
export async function setMetaPage(id: string, input: { pageId: string; pageName: string; picture?: string }): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const c = await own(ctx, id);
    const p = PageInput.safeParse(input);
    if (!p.success) return { ok: false, error: 'Pick a page from the list.' };
    await CompetitorAd.deleteMany({ competitorId: c._id, workspaceId: ctx.ws, pageId: { $ne: p.data.pageId } });
    await Competitor.updateOne({ _id: c._id, workspaceId: ctx.ws }, {
      $set: { metaPageId: p.data.pageId, metaPageName: p.data.pageName, metaPagePicture: p.data.picture, metaPage: p.data.pageName, ads: { status: 'pending', failures: 0 } },
    });
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'competitor.meta_page', c.name, p.data.pageName);
    after(async () => {
      try { const { syncCompetitorAds } = await import('@/lib/competitors/ads'); await syncCompetitorAds(c._id); } catch (err) { console.error('[competitors] first ad sync', c.name, err); }
    });
    revalidatePath(`/app/competitors/${id}`);
    revalidatePath('/app/competitors');
    return { ok: true, message: `Tracking ${p.data.pageName}’s ads. The first read takes about a minute.` };
  });
}

export async function checkAdsNow(id: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const c = await own(ctx, id);
    const { syncCompetitorAds } = await import('@/lib/competitors/ads');
    const r = await syncCompetitorAds(c._id);
    revalidatePath(`/app/competitors/${id}`);
    revalidatePath('/app/competitors');
    const parts = [`${r.active} active ad${r.active === 1 ? '' : 's'} read`, r.added ? `${r.added} new` : '', r.ended ? `${r.ended} stopped` : '', r.analysed ? `${r.analysed} analysed` : ''].filter(Boolean);
    return { ok: true, message: `${c.name}: ${parts.join(', ')}` };
  });
}

export async function generateBriefNow(): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const { generateWeeklyBrief } = await import('@/lib/competitors/brief');
    const b = await generateWeeklyBrief(ctx.workspaceId);
    revalidatePath('/app/competitors');
    return b ? { ok: true, message: 'Brief ready' } : { ok: false, error: 'Add a competitor first.' };
  });
}

/* ── Recreate a competitor ad as our own (OpenAI image) ─────────── */

const RecreateInput = z.object({
  competitorAdId: z.string().min(1),
  mode: z.enum(['close', 'fresh']).default('close'),
  productId: z.string().max(80).optional(),
  productName: z.string().trim().max(120).optional(),
  brandName: z.string().trim().max(80).optional(),
  sameOffer: z.boolean().default(false),
  format: z.enum(['square', 'portrait', 'story', 'landscape']),
  direction: z.string().max(500).optional(),
});

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export async function recreateAd(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return action(async () => {
    const ctx = await requireWorkspace('member');
    const p = RecreateInput.safeParse({
      competitorAdId: fd.get('competitorAdId') ?? '', mode: fd.get('mode') || undefined,
      productId: fd.get('productId') || undefined, productName: fd.get('productName') || undefined,
      brandName: fd.get('brandName') || undefined, sameOffer: fd.get('sameOffer') === 'on',
      format: fd.get('format') ?? 'square', direction: fd.get('direction') || undefined,
    });
    if (!p.success) return { ok: false, error: 'Check the form.' };
    const photo = fd.get('photo');
    let upload: { data: Buffer; type: string; name: string } | undefined;
    if (!p.data.productId && photo instanceof File && photo.size > 0) {
      if (!PHOTO_TYPES.includes(photo.type)) return { ok: false, error: 'Upload a JPG, PNG or WebP photo.' };
      if (photo.size > 10_000_000) return { ok: false, error: 'The photo must be under 10 MB.' };
      upload = { data: Buffer.from(await photo.arrayBuffer()), type: photo.type, name: `product.${photo.type.split('/')[1]}` };
    }
    const req = { ...p.data, upload };
    const { startRecreate, runRecreate } = await import('@/lib/studio/recreate');
    const id = await startRecreate(ctx.workspaceId, ctx.userId, req);
    after(async () => { await runRecreate(ctx.workspaceId, id, req); });
    revalidatePath('/app/studio');
    return { ok: true, message: 'Generating your version. It appears in Studio in about a minute.', data: { id } };
  });
}
