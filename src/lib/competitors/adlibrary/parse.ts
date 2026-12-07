/**
 * Pure parsers for Meta Ad Library pages. No I/O, unit-tested in parse.test.ts.
 *
 * The Ad Library page embeds its first results as JSON in the HTML
 * (`"search_results_connection": {...}`), and every further page arrives as
 * a GraphQL response of the same shape while the page scrolls. Each result
 * carries the ad's id, page, active flag, start date, platforms, a variant
 * count (`collation_count`) and a `snapshot` with the creative and copy.
 */

export interface LibraryAd {
  adArchiveId: string;
  pageId: string;
  pageName: string;
  pagePicture?: string;
  pageLikes?: number;
  active: boolean;
  startedAt?: Date;
  /** Meta's own end date; for active ads it is usually "today" and is ignored. */
  endDate?: Date;
  platforms: string[];
  /** IMAGE, VIDEO, CAROUSEL, DCO (dynamic creative), DPA (catalogue) ... */
  format: string;
  /** How many near-identical ads Meta grouped under this one. */
  variants: number;
  body?: string;
  title?: string;
  cta?: string;
  linkUrl?: string;
  caption?: string;
  images: string[];
  videoPreview?: string;
  videoUrl?: string;
  cards: number;
}

export interface LibraryPage {
  /** Total results Meta reports for the query (not just the loaded ones). */
  count?: number;
  hasNext: boolean;
  ads: LibraryAd[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const unix = (v: unknown): Date | undefined => (typeof v === 'number' && v > 0 ? new Date(v * 1000) : undefined);
/** Meta leaves unfilled template tokens in DPA/DCO ads, e.g. "{{product.name}}". */
const real = (v: unknown): string | undefined => {
  const s = str(v);
  return s && !/\{\{[^}]+\}\}/.test(s) ? s : undefined;
};

/**
 * Read one JSON value that starts at `start` in `s` (an object or array),
 * honouring strings and escapes. Returns undefined when it does not parse.
 */
export function readJsonAt(s: string, start: number): unknown {
  const open = s[start];
  if (open !== '{' && open !== '[') return undefined;
  let depth = 0;
  let inStr = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(s.slice(start, i + 1)); } catch { return undefined; }
      }
    }
  }
  return undefined;
}

const KEY = '"search_results_connection":';

/** Every results connection embedded in a page's HTML or in a GraphQL response body. */
export function connectionsIn(text: string): Obj[] {
  const out: Obj[] = [];
  let i = text.indexOf(KEY);
  while (i >= 0) {
    let j = i + KEY.length;
    while (text[j] === ' ') j++;
    const v = readJsonAt(text, j);
    if (isObj(v)) out.push(v);
    i = text.indexOf(KEY, j);
  }
  return out;
}

/** True when Meta asks this session to solve a CAPTCHA instead of showing ads. */
export function captchaRequired(html: string): boolean {
  return /"xfb_ad_library_is_captcha_required"\s*:\s*true/.test(html);
}

export function parseConnection(conn: Obj): LibraryPage {
  const ads: LibraryAd[] = [];
  for (const edge of arr(conn.edges)) {
    const node = isObj(edge) && isObj(edge.node) ? edge.node : undefined;
    for (const r of arr(node?.collated_results)) {
      const ad = parseResult(r);
      if (ad) ads.push(ad);
    }
  }
  const info = isObj(conn.page_info) ? conn.page_info : undefined;
  return { count: typeof conn.count === 'number' ? conn.count : undefined, hasNext: info?.has_next_page === true, ads };
}

export function parseResult(r: unknown): LibraryAd | null {
  if (!isObj(r)) return null;
  const adArchiveId = str(r.ad_archive_id);
  const sn = isObj(r.snapshot) ? r.snapshot : {};
  const pageId = str(r.page_id) ?? str(sn.page_id);
  if (!adArchiveId || !pageId) return null;

  const cards = arr(sn.cards).filter(isObj);
  const body = isObj(sn.body) ? real(sn.body.text) : real(sn.body);
  const images = [
    ...arr(sn.images).filter(isObj).map((im) => str(im.original_image_url) ?? str(im.resized_image_url)),
    ...cards.map((c) => str(c.original_image_url) ?? str(c.resized_image_url)),
  ].filter((u): u is string => !!u);
  const video = arr(sn.videos).find(isObj) ?? cards.find((c) => str(c.video_preview_image_url) || str(c.video_sd_url));

  return {
    adArchiveId,
    pageId,
    pageName: str(r.page_name) ?? str(sn.page_name) ?? 'Unknown page',
    pagePicture: str(sn.page_profile_picture_url),
    pageLikes: typeof sn.page_like_count === 'number' ? sn.page_like_count : undefined,
    active: r.is_active === true,
    startedAt: unix(r.start_date),
    endDate: unix(r.end_date),
    platforms: arr(r.publisher_platform).map(str).filter((p): p is string => !!p),
    format: str(sn.display_format) ?? (video ? 'VIDEO' : cards.length > 1 ? 'CAROUSEL' : 'IMAGE'),
    variants: typeof r.collation_count === 'number' && r.collation_count > 1 ? r.collation_count : 1,
    body: body ?? real(cards[0]?.body),
    title: real(sn.title) ?? real(cards[0]?.title),
    cta: str(sn.cta_text) ?? str(cards[0]?.cta_text),
    linkUrl: str(sn.link_url) ?? str(cards[0]?.link_url),
    caption: str(sn.caption),
    images: [...new Set(images)].slice(0, 10),
    videoPreview: video ? str(video.video_preview_image_url) : undefined,
    videoUrl: video ? str(video.video_sd_url) ?? str(video.video_hd_url) : undefined,
    cards: cards.length,
  };
}

/** Merge pages of results, first occurrence wins. */
export function mergeAds(pages: LibraryPage[]): LibraryAd[] {
  const seen = new Map<string, LibraryAd>();
  for (const p of pages) for (const a of p.ads) if (!seen.has(a.adArchiveId)) seen.set(a.adArchiveId, a);
  return [...seen.values()];
}

/**
 * Advertisers behind a keyword search, most ads first. Keyword search mixes
 * brands (searching one brand returns marketplaces that stock it), so the
 * merchant picks the exact page to track.
 */
export function advertisersFrom(ads: LibraryAd[]): Array<{ pageId: string; pageName: string; picture?: string; likes?: number; ads: number }> {
  const by = new Map<string, { pageId: string; pageName: string; picture?: string; likes?: number; ads: number }>();
  for (const a of ads) {
    const p = by.get(a.pageId) ?? { pageId: a.pageId, pageName: a.pageName, picture: a.pagePicture, likes: a.pageLikes, ads: 0 };
    p.ads++;
    by.set(a.pageId, p);
  }
  return [...by.values()].sort((a, b) => b.ads - a.ads || (b.likes ?? 0) - (a.likes ?? 0));
}

/** A page id from a pasted Ad Library link, a facebook.com/profile.php?id= link, or a bare id. */
export function pageIdFrom(input: string): string | undefined {
  const s = input.trim();
  if (/^\d{5,20}$/.test(s)) return s;
  try {
    const u = new URL(s.startsWith('http') ? s : `https://${s}`);
    const id = u.searchParams.get('view_all_page_id') ?? u.searchParams.get('id');
    return id && /^\d{5,20}$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

export function libraryUrl(opts: { pageId?: string; q?: string; country?: string; active?: boolean }): string {
  const p = new URLSearchParams({ active_status: opts.active === false ? 'all' : 'active', ad_type: 'all', country: opts.country ?? 'IN', media_type: 'all' });
  if (opts.pageId) { p.set('view_all_page_id', opts.pageId); p.set('search_type', 'page'); }
  else { p.set('q', opts.q ?? ''); p.set('search_type', 'keyword_unordered'); }
  return `https://www.facebook.com/ads/library/?${p.toString()}`;
}

/** Days an ad has been running, as of `now`. */
export function daysRunning(startedAt: Date | undefined, endedAt: Date | undefined, now = new Date()): number {
  if (!startedAt) return 0;
  const end = endedAt ?? now;
  return Math.max(0, Math.floor((end.getTime() - startedAt.getTime()) / 86_400_000));
}

/** Ads still running after this long are almost always profitable: nobody pays for a loser for a month. */
export const WINNER_DAYS = 30;
