import { NextRequest, NextResponse } from 'next/server';
import { appUrl, loginError, newState, redirectWithState, safeNext } from '@/lib/auth/oauth';

export const dynamic = 'force-dynamic';

/** Start "Continue with Google". */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) return loginError(req, 'google_not_configured');

  const { state, nonce } = newState(safeNext(req.nextUrl.searchParams.get('next')));
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${appUrl(req)}/api/auth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return redirectWithState(`https://accounts.google.com/o/oauth2/v2/auth?${params}`, nonce);
}
