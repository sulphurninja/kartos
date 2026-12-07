import { NextRequest, NextResponse } from 'next/server';
import { appUrl, checkState, finishLogin, loginError } from '@/lib/auth/oauth';
import { signInWithIdentity } from '@/lib/auth/users';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest): Promise<NextResponse> {
  const sp = req.nextUrl.searchParams;
  if (sp.get('error')) return loginError(req, 'zaptick_denied');

  const { ok, next } = checkState(req, sp.get('state'));
  const code = sp.get('code');
  if (!ok || !code) return loginError(req, 'invalid_state');

  const base = process.env.ZAPTICK_BASE_URL?.replace(/\/$/, '');
  if (!base) return loginError(req, 'zaptick_not_configured');

  try {
    const res = await fetch(`${base}/api/sso/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code,
        client_id: process.env.ZAPTICK_SSO_CLIENT_ID,
        client_secret: process.env.ZAPTICK_SSO_CLIENT_SECRET,
        redirect_uri: `${appUrl(req)}/api/auth/zaptick/callback`,
      }),
    });
    if (!res.ok) return loginError(req, 'zaptick_token_failed');
    const info = (await res.json()) as {
      sub?: string; email?: string; email_verified?: boolean; name?: string; picture?: string;
    };
    if (!info.sub || !info.email || info.email_verified !== true) return loginError(req, 'email_not_verified');

    const token = await signInWithIdentity({
      provider: 'zaptick',
      subject: info.sub,
      email: info.email,
      name: info.name,
      avatarUrl: info.picture,
    });
    return finishLogin(req, token, next);
  } catch (err) {
    console.error('[auth/zaptick] callback failed', err);
    return loginError(req, 'server_error');
  }
}
