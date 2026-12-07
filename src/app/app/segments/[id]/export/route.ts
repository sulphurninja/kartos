import mongoose from 'mongoose';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import { compileSegment } from '@/lib/segments/compile';
import { customersCsvResponse } from '@/lib/analytics/exports';
import { audit } from '@/lib/audit';
import Segment from '@/models/Segment';

export const dynamic = 'force-dynamic';

/** Everyone in a segment, as CSV. Phone and email only for members and above. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireWorkspace();
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return new Response('Not found', { status: 404 });
  const seg = await Segment.findOne({ _id: id, workspaceId: ctx.ws }).lean();
  if (!seg) return new Response('Not found', { status: 404 });
  const includeContact = canEdit(ctx.role);
  await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'segment.exported', seg.name, includeContact ? 'with contact details' : 'contact details masked');
  return customersCsvResponse(compileSegment(ctx.workspaceId, seg.match, seg.rules), { 'stats.totalSpent': -1 }, {
    includeContact,
    filename: `segment-${seg.name.toLowerCase().replace(/\s+/g, '-')}.csv`,
  });
}
