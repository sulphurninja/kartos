import 'server-only';
import { existsSync } from 'fs';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { advertisersFrom, captchaRequired, connectionsIn, libraryUrl, mergeAds, parseConnection, type LibraryAd, type LibraryPage } from './parse';

/**
 * Reads the public Meta Ad Library the way a visitor does: open the page in
 * a real browser (no login), read the results it embeds, and scroll for more
 * while the page fetches them itself. Meta refuses plain HTTP clients, so a
 * browser is required:
 *
 *   BROWSER_WS_ENDPOINT  a remote Chrome (CDP) to connect to, e.g. a
 *                        self-hosted browser container. Needed on serverless.
 *   CHROME_PATH          a local Chrome/Chromium/Edge binary. Detected on
 *                        common install paths when unset.
 *
 * Load is kept low on purpose: one page at a time, a pause between
 * competitors, a cap on scrolls. If Meta shows a CAPTCHA we stop and report
 * it; we never try to solve or get around it.
 */

const CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

function localBrowserPath(): string | undefined {
  const env = process.env.CHROME_PATH?.trim();
  if (env) return env;
  return CANDIDATES.find((p) => existsSync(p));
}

export function adLibraryAvailable(): boolean {
  return !!process.env.BROWSER_WS_ENDPOINT?.trim() || !!localBrowserPath();
}

export class AdLibraryError extends Error {
  constructor(message: string, readonly code: 'no_browser' | 'captcha' | 'blocked' | 'timeout' | 'failed') { super(message); }
}

async function openBrowser(): Promise<Browser> {
  const { chromium } = await import('playwright-core');
  const ws = process.env.BROWSER_WS_ENDPOINT?.trim();
  if (ws) return chromium.connectOverCDP(ws, { timeout: 30_000 });
  const executablePath = localBrowserPath();
  if (!executablePath) {
    throw new AdLibraryError('No browser available to read the Meta Ad Library. Install Chrome on the server, or set BROWSER_WS_ENDPOINT.', 'no_browser');
  }
  return chromium.launch({ executablePath, headless: true, args: ['--no-first-run', '--no-default-browser-check'] });
}

/** Run `fn` with one shared browser context, always closing it afterwards. */
export async function withAdLibrary<T>(fn: (ctx: BrowserContext) => Promise<T>): Promise<T> {
  const browser = await openBrowser();
  try {
    const ctx = await browser.newContext({ locale: 'en-US', viewport: { width: 1400, height: 1800 } });
    try { return await fn(ctx); } finally { await ctx.close().catch(() => {}); }
  } finally {
    await browser.close().catch(() => {});
  }
}

async function load(ctx: BrowserContext, url: string, maxScrolls: number, enough: (ads: number) => boolean): Promise<{ pages: LibraryPage[]; complete: boolean }> {
  const page: Page = await ctx.newPage();
  const extra: LibraryPage[] = [];
  page.on('response', async (res) => {
    if (!res.url().includes('/api/graphql')) return;
    try {
      const text = await res.text();
      for (const c of connectionsIn(text)) extra.push(parseConnection(c));
    } catch { /* a response we cannot read is just skipped */ }
  });
  try {
    // Meta's first response can carry a 4xx status while the page still loads its results, so judge by content.
    const nav = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    let html = '';
    let first: LibraryPage[] = [];
    for (let i = 0; i < 4 && !first.length; i++) {
      await page.waitForTimeout(i === 0 ? 3_500 : 2_500);
      html = await page.content();
      if (captchaRequired(html)) throw new AdLibraryError('Meta asked for a CAPTCHA, so this check was skipped. It retries automatically later.', 'captcha');
      first = connectionsIn(html).map(parseConnection);
    }
    if (!first.length && nav && nav.status() >= 400) throw new AdLibraryError(`Meta refused the Ad Library request (${nav.status()}). It retries automatically later.`, 'blocked');
    if (!first.length) {
      // No embedded results: either no ads at all, or a page we do not recognise.
      if (/no ads match|no results/i.test(html) || html.includes('"count":0')) return { pages: [], complete: true };
      throw new AdLibraryError('The Ad Library page did not contain results. Meta may have changed the page; this is logged for a fix.', 'failed');
    }
    const pages = [...first];
    let lastSeen = 0;
    for (let i = 0; i < maxScrolls; i++) {
      const loaded = mergeAds([...pages, ...extra]).length;
      if (enough(loaded) || !([...pages, ...extra].at(-1)?.hasNext ?? false)) break;
      await page.mouse.wheel(0, 20_000);
      await page.waitForTimeout(2_200 + Math.floor(Math.random() * 800));
      // Two scrolls with nothing new: the list has ended or loading stalled.
      const now = mergeAds([...pages, ...extra]).length;
      if (now === loaded && lastSeen === loaded) break;
      lastSeen = loaded;
    }
    const all = [...pages, ...extra];
    const total = first[0]?.count;
    const complete = !(all.at(-1)?.hasNext ?? false) || (total != null && mergeAds(all).length >= total);
    return { pages: all, complete };
  } catch (err) {
    if (err instanceof AdLibraryError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new AdLibraryError(/timeout/i.test(msg) ? 'The Ad Library took too long to load. It retries automatically.' : `Could not read the Ad Library: ${msg.slice(0, 200)}`, /timeout/i.test(msg) ? 'timeout' : 'failed');
  } finally {
    await page.close().catch(() => {});
  }
}

export interface PageAds { ads: LibraryAd[]; total?: number; complete: boolean }

/** Active ads of one Facebook page, newest first, up to `max`. */
export async function readPageAds(ctx: BrowserContext, pageId: string, opts: { country?: string; max?: number } = {}): Promise<PageAds> {
  const max = opts.max ?? 150;
  const { pages, complete } = await load(ctx, libraryUrl({ pageId, country: opts.country }), Math.ceil(max / 10), (n) => n >= max);
  // A page-scoped view should only hold this page's ads; drop anything else defensively.
  const ads = mergeAds(pages).filter((a) => a.pageId === pageId).slice(0, max);
  return { ads, total: pages[0]?.count, complete: complete && ads.length < max };
}

/** Pages advertising under a keyword, most ads first, for the "find their page" picker. */
export async function searchAdvertisers(ctx: BrowserContext, q: string, country?: string) {
  const { pages } = await load(ctx, libraryUrl({ q, country }), 2, (n) => n >= 60);
  return advertisersFrom(mergeAds(pages)).slice(0, 8);
}
