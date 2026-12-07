import { NextRequest, NextResponse } from 'next/server';
import { devToolsDenied } from '@/lib/dev/guard';
import { safeNext } from '@/lib/auth/oauth';
import { signInWithIdentity } from '@/lib/auth/users';
import { SESSION_COOKIE, sessionCookieOptions } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Dev only: sign in as a local dev merchant without Google/Zaptick credentials. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const denied = devToolsDenied();
  if (denied) return denied;
  const token = await signInWithIdentity({
    provider: 'google',
    subject: 'dev-local-merchant',
    email: 'dev@kartos.local',
    name: 'Dev Merchant',
  });
  // Same origin as the request, so a second dev server on another port works too.
  const res = NextResponse.redirect(new URL(safeNext(req.nextUrl.searchParams.get('next')), req.nextUrl.origin));
  res.cookies.set({ name: SESSION_COOKIE, value: token, ...sessionCookieOptions });
  return res;
}
