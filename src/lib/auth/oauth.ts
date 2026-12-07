import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, sessionCookieOptions } from '@/lib/session';

export const STATE_COOKIE = 'hn_oauth_state';

/** Public origin of this app. Behind a proxy req.url is not trustworthy. */
export function appUrl(req?: NextRequest): string {
  return (process.env.APP_URL || req?.nextUrl.origin || 'http://localhost:3100').replace(/\/$/, '');
}

/** Only allow same-site relative paths, to avoid open redirects. */
export function safeNext(next: string | null | undefined, fallback = '/app'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return fallback;
  return next;
}

/** state = nonce.base64url(next). The nonce is also stored in an httpOnly cookie. */
export function newState(next: string): { state: string; nonce: string } {
  const nonce = randomBytes(16).toString('hex');
  const state = `${nonce}.${Buffer.from(next).toString('base64url')}`;
  return { state, nonce };
}

export function checkState(req: NextRequest, state: string | null): { ok: boolean; next: string } {
  const cookieNonce = req.cookies.get(STATE_COOKIE)?.value;
  if (!state || !cookieNonce) return { ok: false, next: '/app' };
  const [nonce, encoded] = state.split('.');
  if (!nonce || nonce !== cookieNonce) return { ok: false, next: '/app' };
  let next = '/app';
  try {
    next = safeNext(Buffer.from(encoded ?? '', 'base64url').toString('utf8'));
  } catch {
    /* fall through to default */
  }
  return { ok: true, next };
}

export function redirectWithState(url: string, nonce: string): NextResponse {
  const res = NextResponse.redirect(url);
  res.cookies.set({
    name: STATE_COOKIE,
    value: nonce,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 600,
  });
  return res;
}

export function loginError(req: NextRequest, code: string): NextResponse {
  const res = NextResponse.redirect(`${appUrl(req)}/login?error=${encodeURIComponent(code)}`);
  res.cookies.delete(STATE_COOKIE);
  return res;
}

export function finishLogin(req: NextRequest, token: string, next: string): NextResponse {
  const res = NextResponse.redirect(`${appUrl(req)}${next}`);
  res.cookies.set({ name: SESSION_COOKIE, value: token, ...sessionCookieOptions });
  res.cookies.delete(STATE_COOKIE);
  return res;
}
