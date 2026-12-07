import { NextRequest, NextResponse } from 'next/server';
import { appUrl, newState, redirectWithState } from '@/lib/auth/oauth';
import { getSession } from '@/lib/session';
import { isShopifyConfigured, normaliseShop, shopifyConfig } from '@/lib/shopify/config';

export const dynamic = 'force-dynamic';

/** Start connecting a store: /api/shopify/install?shop=acme(.myshopify.com) */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const back = (code: string) => NextResponse.redirect(`${appUrl(req)}/app/settings?shopify=${code}`);

  const session = await getSession();
  if (!session) return NextResponse.redirect(`${appUrl(req)}/login?next=/app/settings`);
  if (!isShopifyConfigured()) return back('not_configured');

  const shop = normaliseShop(req.nextUrl.searchParams.get('shop'));
  if (!shop) return back('invalid_shop');

  const { apiKey, scopes } = shopifyConfig();
  const { state, nonce } = newState('/app/settings');
  const params = new URLSearchParams({
    client_id: apiKey,
    scope: scopes,
    redirect_uri: `${appUrl(req)}/api/shopify/callback`,
    state,
  });
  return redirectWithState(`https://${shop}/admin/oauth/authorize?${params}`, nonce);
}
