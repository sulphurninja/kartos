import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db';
import Media from '@/models/Media';

export const dynamic = 'force-dynamic';

/** Serve a generated file by its random key. Files never change, so they cache forever. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(key)) return new NextResponse('Not found', { status: 404 });
  await dbConnect();
  const m = await Media.findOne({ key }).select('contentType data').lean();
  if (!m) return new NextResponse('Not found', { status: 404 });
  const buf = Buffer.isBuffer(m.data) ? m.data : Buffer.from((m.data as unknown as { buffer: ArrayBuffer }).buffer);
  return new NextResponse(new Uint8Array(buf), {
    headers: { 'Content-Type': m.contentType, 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Length': String(buf.length) },
  });
}
