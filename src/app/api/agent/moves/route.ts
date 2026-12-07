import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { listMoves } from '@/lib/agent/facts';

export const dynamic = 'force-dynamic';

/** The agent's open moves as JSON (for the command bar and other surfaces). */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const moves = await listMoves(session.workspaceId);
  return NextResponse.json({ moves });
}
