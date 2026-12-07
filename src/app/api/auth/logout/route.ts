import { NextRequest, NextResponse } from 'next/server';
import { appUrl } from '@/lib/auth/oauth';
import { SESSION_COOKIE } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest): Promise<NextResponse> {
  const res = NextResponse.redirect(`${appUrl(req)}/login`, { status: 303 });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
