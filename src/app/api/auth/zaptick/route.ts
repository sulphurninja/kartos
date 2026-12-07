import { NextRequest, NextResponse } from 'next/server';
import { appUrl, loginError, newState, redirectWithState, safeNext } from '@/lib/auth/oauth';

export const dynamic = 'force-dynamic';

/**
 * Start "Login with Zaptick". Zaptick is the identity provider: it signs the
 * user in (or reuses their session), then sends them back here with a one-time
 * code that the callback exchanges server-to-server.
 *
 * Contract Zaptick must provide (see docs/zaptick-sso.md):
 *   GET  {ZAPTICK_BASE_URL}/sso/authorize?client_id&redirect_uri&state
 *   POST {ZAPTICK_BASE_URL}/api/sso/token  { code, client_id, client_secret, redirect_uri }
 *        -> { sub, email, email_verified, name, picture }
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const base = process.env.ZAPTICK_BASE_URL;
  const clientId = process.env.ZAPTICK_SSO_CLIENT_ID;
  if (!base || !clientId || !process.env.ZAPTICK_SSO_CLIENT_SECRET) {
    return loginError(req, 'zaptick_not_configured');
  }

  const { state, nonce } = newState(safeNext(req.nextUrl.searchParams.get('next')));
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${appUrl(req)}/api/auth/zaptick/callback`,
    state,
  });
  return redirectWithState(`${base.replace(/\/$/, '')}/sso/authorize?${params}`, nonce);
}
