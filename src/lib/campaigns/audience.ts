import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import { compileSegment, describeRules } from '@/lib/segments/compile';
import Customer from '@/models/Customer';
import Segment from '@/models/Segment';
import type { ICampaign } from '@/models/Campaign';

/** WhatsApp needs a number; everyone else is out of every campaign audience. */
const HAS_PHONE = { phone: { $exists: true, $nin: [null, ''] } };

export type Audience = ICampaign['audience'];

/** Customer filter for a campaign audience, or null if it no longer resolves (segment deleted). */
export async function audienceFilter(workspaceId: string, audience: Audience): Promise<Record<string, unknown> | null> {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  if (audience.kind === 'segment') {
    if (!audience.segmentId) return null;
    const seg = await Segment.findOne({ _id: audience.segmentId, workspaceId: ws }).lean();
    if (!seg) return null;
    return { ...compileSegment(workspaceId, seg.match, seg.rules), ...HAS_PHONE };
  }
  if (audience.kind === 'tier') {
    if (!audience.tier) return null;
    return { workspaceId: ws, 'rfm.tier': audience.tier, ...HAS_PHONE };
  }
  return { workspaceId: ws, ...HAS_PHONE };
}

export async function countAudience(workspaceId: string, audience: Audience): Promise<number | null> {
  const f = await audienceFilter(workspaceId, audience);
  if (!f) return null;
  return Customer.countDocuments(f);
}

/** Segments for pickers, with a plain-English summary. */
export async function listSegments(workspaceId: string) {
  await dbConnect();
  const rows = await Segment.find({ workspaceId: new mongoose.Types.ObjectId(workspaceId) }).sort({ updatedAt: -1 }).limit(200).lean();
  return rows.map((s) => ({ id: String(s._id), name: s.name, summary: describeRules(s.rules ?? [], s.match) }));
}
