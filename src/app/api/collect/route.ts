import { after, NextRequest, NextResponse } from 'next/server';
import { PixelBatch, WindowLimiter } from '@/lib/visitors/pixel';
import { ingestBatch, resolvePixelKey } from '@/lib/visitors/ingest';

export const dynamic = 'force-dynamic';

/**
 * Storefront pixel collector. Shopify's custom pixel posts batches here with
 * sendBeacon / fetch(keepalive) as text/plain (no preflight, no cookies).
 * Authenticated by the store's public pixel key. Always answers 204 with no
 * body, so nothing about the visitor or the workspace is ever echoed back.
 */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};
const MAX_BYTES = 64 * 1024;

// Per instance: 600 events/min per IP, 20k events/min per store key.
const byIp = new WindowLimiter(600, 60_000);
const byKey = new WindowLimiter(20_000, 60_000);

const done = (status = 204) => new NextResponse(null, { status, headers: CORS });

export function OPTIONS() {
  return done(204);
}

export async function POST(req: NextRequest) {
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > MAX_BYTES) return done(413);
  const raw = await req.text();
  if (!raw || raw.length > MAX_BYTES) return done(raw ? 413 : 400);

  let json: unknown;
  try { json = JSON.parse(raw); } catch { return done(400); }
  const parsed = PixelBatch.safeParse(json);
  if (!parsed.success) return done(400);
  const { k, e } = parsed.data;

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim() || req.headers.get('x-real-ip') || 'unknown';
  if (!byIp.take(ip, e.length) || !byKey.take(k, e.length)) return done(429);

  const store = await resolvePixelKey(k);
  if (!store) return done(401);

  after(async () => {
    try { await ingestBatch(store, e); } catch (err) { console.error('[collect]', store.shop, err); }
  });
  return done(204);
}
