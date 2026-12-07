import { after, NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { dbConnect } from '@/lib/db';
import Store from '@/models/Store';
import { importBackfillIfReady, startBackfill } from '@/lib/shopify/backfill';
import { canAdmin } from '@/lib/auth/guard';

export const dynamic = 'force-dynamic';

/**
 * GET  -> the workspace's stores with sync progress. Also nudges a finished
 *         export into import, so history arrives even when the finish
 *         webhook can't reach us (local dev, a dropped delivery).
 * POST -> { shop } re-runs the full history import.
 */
export async function GET(): Promise<NextResponse> {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'unauthenticated' }, { status: 401 });
  await dbConnect();

  const stores = await Store.find({ workspaceId: session.workspaceId, uninstalledAt: { $exists: false } })
    .select('shop name currency sync installedAt lastWebhookAt workspaceId')
    .lean();

  for (const s of stores) {
    if (s.sync?.status === 'running') after(() => importBackfillIfReady(s).catch((e) => console.error('[stores] import nudge', e)));
  }

  return NextResponse.json({
    stores: stores.map((s) => ({
      shop: s.shop,
      name: s.name,
      currency: s.currency,
      installedAt: s.installedAt,
      lastWebhookAt: s.lastWebhookAt,
      sync: {
        status: s.sync?.status ?? 'idle',
        ordersImported: s.sync?.ordersImported ?? 0,
        finishedAt: s.sync?.finishedAt,
        error: s.sync?.error,
      },
    })),
  });
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'unauthenticated' }, { status: 401 });
  if (!canAdmin(session.role)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const { shop } = (await req.json().catch(() => ({}))) as { shop?: string };
  await dbConnect();

  const store = await Store.findOne({ shop, workspaceId: session.workspaceId, uninstalledAt: { $exists: false } }).lean();
  if (!store) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (store.sync?.status === 'running' || store.sync?.status === 'importing') {
    return NextResponse.json({ error: 'already_syncing' }, { status: 409 });
  }
  try {
    await startBackfill(store.shop);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'failed' }, { status: 502 });
  }
}
