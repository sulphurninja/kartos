import { describe, expect, it } from 'vitest';
import { advertisersFrom, captchaRequired, connectionsIn, daysRunning, libraryUrl, mergeAds, pageIdFrom, parseConnection, readJsonAt } from './parse';

// The shape the Ad Library embeds in its HTML and returns while scrolling (values synthetic).
const result = (over: Record<string, unknown> = {}, snap: Record<string, unknown> = {}) => ({
  ad_archive_id: '111', collation_count: null, collation_id: null, is_active: true, page_id: '900', page_name: 'Brand',
  start_date: 1_790_000_000, end_date: 1_796_457_600, publisher_platform: ['FACEBOOK', 'INSTAGRAM'],
  snapshot: {
    page_id: '900', page_name: 'Brand', page_profile_picture_url: 'https://cdn/p.jpg', page_like_count: 120000,
    caption: 'brand.in', cta_text: 'Shop now', cta_type: 'SHOP_NOW', display_format: 'IMAGE',
    body: { text: 'Flat 40% off on the Vitamin C serum. Today only.' }, title: 'Vitamin C Serum', link_url: 'https://brand.in/p/serum',
    images: [{ original_image_url: 'https://cdn/a.jpg', resized_image_url: 'https://cdn/a-600.jpg' }], videos: [], cards: [],
    ...snap,
  },
  ...over,
});
const connection = (results: unknown[], extra: Record<string, unknown> = {}) => ({
  count: 1125, edges: results.map((r) => ({ node: { collated_results: [r] } })), page_info: { end_cursor: 'x', has_next_page: true }, ...extra,
});

describe('readJsonAt / connectionsIn', () => {
  it('reads a JSON object out of surrounding HTML, honouring strings with braces', () => {
    const html = `<script>{"x":1,"search_results_connection":${JSON.stringify(connection([result({}, { body: { text: 'Use code {SAVE} } now' } })]))},"y":"}"}</script>`;
    const conns = connectionsIn(html);
    expect(conns).toHaveLength(1);
    expect(parseConnection(conns[0]!).ads[0]!.body).toBe('Use code {SAVE} } now');
    expect(readJsonAt('{"a":"\\"}"}', 0)).toEqual({ a: '"}' });
    expect(readJsonAt('{broken', 0)).toBeUndefined();
  });
  it('finds the connection in a GraphQL response body', () => {
    const body = JSON.stringify({ data: { ad_library_main: { search_results_connection: connection([result()], { count: undefined }) } } });
    const page = parseConnection(connectionsIn(body)[0]!);
    expect(page.ads).toHaveLength(1);
    expect(page.hasNext).toBe(true);
  });
  it('spots the CAPTCHA wall', () => {
    expect(captchaRequired('"xfb_ad_library_is_captcha_required":true')).toBe(true);
    expect(captchaRequired('"xfb_ad_library_is_captcha_required":false')).toBe(false);
  });
});

describe('parseConnection', () => {
  it('maps an image ad', () => {
    const { count, ads } = parseConnection(connection([result()]));
    expect(count).toBe(1125);
    expect(ads[0]).toMatchObject({
      adArchiveId: '111', pageId: '900', pageName: 'Brand', active: true, platforms: ['FACEBOOK', 'INSTAGRAM'], format: 'IMAGE', variants: 1,
      body: 'Flat 40% off on the Vitamin C serum. Today only.', title: 'Vitamin C Serum', cta: 'Shop now', linkUrl: 'https://brand.in/p/serum',
      images: ['https://cdn/a.jpg'], pageLikes: 120000,
    });
    expect(ads[0]!.startedAt?.toISOString()).toBe(new Date(1_790_000_000_000).toISOString());
  });
  it('maps a video ad and the variant count', () => {
    const { ads } = parseConnection(connection([result({ collation_count: 6 }, { display_format: 'VIDEO', images: [], videos: [{ video_preview_image_url: 'https://cdn/v.jpg', video_sd_url: 'https://cdn/v.mp4' }] })]));
    expect(ads[0]).toMatchObject({ format: 'VIDEO', variants: 6, videoPreview: 'https://cdn/v.jpg', videoUrl: 'https://cdn/v.mp4', images: [] });
  });
  it('reads copy from cards and drops unfilled catalogue tokens', () => {
    const { ads } = parseConnection(connection([result({}, {
      display_format: 'DPA', title: '{{product.name}}', body: { text: '{{product.brand}}' }, images: [],
      cards: [
        { body: 'Pink Friday Sale is LIVE', title: 'Lip Crayon', cta_text: 'Shop Now', link_url: 'https://brand.in/p/1', original_image_url: 'https://cdn/c1.jpg' },
        { body: 'Pink Friday Sale is LIVE', title: 'Body Lotion', original_image_url: 'https://cdn/c2.jpg' },
      ],
    })]));
    expect(ads[0]).toMatchObject({ format: 'DPA', title: 'Lip Crayon', body: 'Pink Friday Sale is LIVE', images: ['https://cdn/c1.jpg', 'https://cdn/c2.jpg'], cards: 2 });
  });
  it('skips results without an id', () => {
    expect(parseConnection(connection([{ snapshot: {} }, result()])).ads).toHaveLength(1);
  });
});

describe('helpers', () => {
  it('mergeAds keeps the first occurrence', () => {
    const a = parseConnection(connection([result()]));
    const b = parseConnection(connection([result({ is_active: false }), result({ ad_archive_id: '222' })]));
    const m = mergeAds([a, b]);
    expect(m.map((x) => x.adArchiveId)).toEqual(['111', '222']);
    expect(m[0]!.active).toBe(true);
  });
  it('advertisersFrom ranks pages by ads found', () => {
    const { ads } = parseConnection(connection([
      result({ ad_archive_id: '1', page_id: '7', page_name: 'Marketplace' }, { page_id: '7', page_name: 'Marketplace' }),
      result({ ad_archive_id: '2' }), result({ ad_archive_id: '3' }),
    ]));
    expect(advertisersFrom(ads).map((p) => [p.pageName, p.ads])).toEqual([['Brand', 2], ['Marketplace', 1]]);
  });
  it('pageIdFrom reads links and bare ids', () => {
    expect(pageIdFrom('619181354927737')).toBe('619181354927737');
    expect(pageIdFrom('https://www.facebook.com/ads/library/?active_status=active&view_all_page_id=619181354927737')).toBe('619181354927737');
    expect(pageIdFrom('facebook.com/profile.php?id=100044142710696')).toBe('100044142710696');
    expect(pageIdFrom('mamaearth')).toBeUndefined();
  });
  it('libraryUrl and daysRunning', () => {
    expect(libraryUrl({ pageId: '900' })).toContain('view_all_page_id=900');
    expect(libraryUrl({ q: 'brand' })).toContain('q=brand');
    const start = new Date('2026-10-01T00:00:00Z');
    expect(daysRunning(start, undefined, new Date('2026-11-05T12:00:00Z'))).toBe(35);
    expect(daysRunning(start, new Date('2026-10-04T00:00:00Z'))).toBe(3);
    expect(daysRunning(undefined, undefined)).toBe(0);
  });
});
