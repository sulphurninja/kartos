import { randomBytes } from 'crypto';
import { after, NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { appUrl, checkState, STATE_COOKIE } from '@/lib/auth/oauth';
import { getSession } from '@/lib/session';
import { dbConnect } from '@/lib/db';
import Store from '@/models/Store';
import { normaliseShop, shopifyConfig } from '@/lib/shopify/config';
import { verifyOAuthHmac } from '@/lib/shopify/hmac';
import { exchangeCode, grantToStoreFields } from '@/lib/shopify/token';
import { fetchShopInfo, registerWebhooks } from '@/lib/shopify/install';
import { startBackfill } from '@/lib/shopify/backfill';
import { syncProducts } from '@/lib/catalog/products';

export const dynamic = 'force-dynamic';

/**
 * Shopify OAuth callback. Order matters: verify the redirect really came
 * from Shopify (HMAC) and from our own install click (state cookie) before
 * touching the code.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const back = (code: string) => {
    const res = NextResponse.redirect(`${appUrl(req)}/app/settings?shopify=${code}`);
    res.cookies.delete(STATE_COOKIE);
    return res;
  };

  const sp = req.nextUrl.searchParams;
  const { apiSecret } = shopifyConfig();
  if (!verifyOAuthHmac(sp, apiSecret)) return back('invalid_signature');
  if (!checkState(req, sp.get('state')).ok) return back('expired');

  const shop = normaliseShop(sp.get('shop'));
  const code = sp.get('code');
  if (!shop || !code) return back('invalid_shop');

  const session = await getSession();
  if (!session) return NextResponse.redirect(`${appUrl(req)}/login?next=/app/settings`);

  try {
    await dbConnect();
    const existing = await Store.findOne({ shop }).select('workspaceId uninstalledAt').lean();
    if (existing && !existing.uninstalledAt && String(existing.workspaceId) !== session.workspaceId) {
      return back('linked_elsewhere');
    }

    const grant = await exchangeCode(shop, code);
    const info = await fetchShopInfo(shop, grant.access_token);

    await Store.updateOne(
      { shop },
      {
        $set: {
          workspaceId: new mongoose.Types.ObjectId(session.workspaceId),
          platform: 'shopify',
          ...grantToStoreFields(grant),
          ...info,
          installedAt: new Date(),
          sync: { status: 'idle' },
        },
        $unset: { uninstalledAt: 1 },
        $setOnInsert: { pixelToken: randomBytes(24).toString('base64url') },
      },
      { upsert: true },
    );

    // Webhooks + history import happen after the redirect so the merchant isn't kept waiting.
    after(async () => {
      try {
        await registerWebhooks(shop, grant.access_token);
      } catch (err) {
        console.error(`[shopify] webhook registration failed for ${shop}`, err);
      }
      try {
        await syncProducts(session.workspaceId, shop);
      } catch (err) {
        console.error(`[shopify] product sync failed for ${shop}`, err);
      }
      try {
        await startBackfill(shop);
      } catch (err) {
        console.error(`[shopify] backfill start failed for ${shop}`, err);
        await Store.updateOne({ shop }, { $set: { 'sync.status': 'failed', 'sync.error': String(err) } });
      }
    });

    return back('connected');
  } catch (err) {
    console.error(`[shopify] callback failed for ${shop}`, err);
    return back('failed');
  }
}
