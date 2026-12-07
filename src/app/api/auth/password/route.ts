import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db';
import { finishLogin, loginError, safeNext } from '@/lib/auth/oauth';
import { verifyPassword } from '@/lib/auth/password';
import { signSession } from '@/lib/session';
import User from '@/models/User';

export const dynamic = 'force-dynamic';

/**
 * Email + password sign-in, for accounts an admin gave a password to. Off
 * unless PASSWORD_LOGIN=1. Failed attempts are limited per email and per IP
 * (in memory, so per server instance: enough to stop casual guessing).
 */
const WINDOW_MS = 15 * 60_000;
const MAX_FAILS = 8;
const fails = new Map<string, { n: number; until: number }>();

function limited(keys: string[]): boolean {
  const now = Date.now();
  return keys.some((k) => { const f = fails.get(k); return !!f && f.until > now && f.n >= MAX_FAILS; });
}
function recordFail(keys: string[]) {
  const now = Date.now();
  for (const k of keys) {
    const f = fails.get(k);
    fails.set(k, f && f.until > now ? { n: f.n + 1, until: f.until } : { n: 1, until: now + WINDOW_MS });
  }
  if (fails.size > 5000) for (const [k, f] of fails) if (f.until <= now) fails.delete(k);
}

/** A POST answered with a redirect must become a GET (303), keeping any cookies set. */
const asGet = (res: NextResponse) => NextResponse.redirect(res.headers.get('location')!, { status: 303, headers: res.headers });

export async function POST(req: NextRequest): Promise<NextResponse> {
  return asGet(await signIn(req));
}

async function signIn(req: NextRequest): Promise<NextResponse> {
  if (process.env.PASSWORD_LOGIN !== '1') return loginError(req, 'password_off');
  const form = await req.formData().catch(() => null);
  const email = String(form?.get('email') ?? '').trim().toLowerCase().slice(0, 200);
  const password = String(form?.get('password') ?? '').slice(0, 200);
  const next = safeNext(String(form?.get('next') ?? '') || null);
  if (!email || !password) return loginError(req, 'bad_password');

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const keys = [`e:${email}`, `i:${ip}`];
  if (limited(keys)) return loginError(req, 'too_many');

  try {
    await dbConnect();
    const user = await User.findOne({ email }).select('+passwordHash email name role workspaceId');
    const ok = await verifyPassword(password, user?.passwordHash);
    if (!user || !ok) { recordFail(keys); return loginError(req, 'bad_password'); }
    user.lastLoginAt = new Date();
    await user.save();
    const token = await signSession({ userId: String(user._id), workspaceId: String(user.workspaceId), email: user.email, name: user.name, role: user.role ?? 'member' });
    return finishLogin(req, token, next);
  } catch (err) {
    console.error('[auth/password]', err);
    return loginError(req, 'server_error');
  }
}
