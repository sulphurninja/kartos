import { NextResponse } from 'next/server';

/** Dev tools exist only in `next dev` with HN_DEV_TOOLS=1. Anywhere else they 404. */
export function devToolsDenied(): NextResponse | null {
  const on = process.env.NODE_ENV === 'development' && process.env.HN_DEV_TOOLS === '1';
  return on ? null : new NextResponse('Not found', { status: 404 });
}
