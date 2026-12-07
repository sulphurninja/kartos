import { NextRequest, NextResponse } from 'next/server';
import { appUrl, checkState, finishLogin, loginError } from '@/lib/auth/oauth';
import { signInWithIdentity } from '@/lib/auth/users';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest): Promise<NextResponse> {
  const sp = req.nextUrl.searchParams;
  if (sp.get('error')) return loginError(req, 'google_denied');

  const { ok, next } = checkState(req, sp.get('state'));
  const code = sp.get('code');
  if (!ok || !code) return loginError(req, 'invalid_state');

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID ?? '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
        redirect_uri: `${appUrl(req)}/api/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) return loginError(req, 'google_token_failed');
    const { access_token } = (await tokenRes.json()) as { access_token?: string };
    if (!access_token) return loginError(req, 'google_token_failed');

    const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${access_token}` },
    });
    if (!infoRes.ok) return loginError(req, 'google_profile_failed');
    const info = (await infoRes.json()) as {
      sub: string; email?: string; email_verified?: boolean; name?: string; picture?: string;
    };
    if (!info.email || info.email_verified !== true) return loginError(req, 'email_not_verified');

    const token = await signInWithIdentity({
      provider: 'google',
      subject: info.sub,
      email: info.email,
      name: info.name,
      avatarUrl: info.picture,
    });
    return finishLogin(req, token, next);
  } catch (err) {
    console.error('[auth/google] callback failed', err);
    return loginError(req, 'server_error');
  }
}
