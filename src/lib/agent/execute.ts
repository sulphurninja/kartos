import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import { getSettings, updateSettings } from '@/lib/settings';
import { installPreset } from '@/lib/automation/presets';
import { compileSegment, describeRules } from '@/lib/segments/compile';
import Customer from '@/models/Customer';
import MoveDecision from '@/models/MoveDecision';
import Segment from '@/models/Segment';
import type { Move } from './moves';
import { listMoves } from './facts';

export interface MoveOutcome { kind: string; id?: string; href?: string; message: string }

/**
 * Carry out an approved move. The move is re-derived from current data
 * (never trusted from the client), so a stale or forged id does nothing.
 */
export async function approveMove(workspaceId: string, userId: string, moveId: string): Promise<MoveOutcome> {
  await dbConnect();
  const move = (await listMoves(workspaceId)).find((m) => m.id === moveId);
  if (!move) throw new Error('This move is no longer open. The data behind it has changed.');
  const outcome = await run(workspaceId, userId, move);
  await MoveDecision.updateOne(
    { workspaceId: new mongoose.Types.ObjectId(workspaceId), moveId },
    {
      $set: {
        decision: 'approved', decidedAt: new Date(), decidedBy: new mongoose.Types.ObjectId(userId),
        result: { kind: outcome.kind, id: outcome.id, href: outcome.href },
      },
      $unset: { snoozeUntil: 1 },
    },
    { upsert: true },
  );
  return outcome;
}

/** Hide a move for 30 days; it returns afterwards only if still relevant. */
export async function dismissMove(workspaceId: string, userId: string, moveId: string, days = 30) {
  await dbConnect();
  await MoveDecision.updateOne(
    { workspaceId: new mongoose.Types.ObjectId(workspaceId), moveId },
    { $set: { decision: 'dismissed', decidedAt: new Date(), decidedBy: new mongoose.Types.ObjectId(userId), snoozeUntil: new Date(Date.now() + days * 86_400_000) } },
    { upsert: true },
  );
}

async function run(workspaceId: string, userId: string, move: Move): Promise<MoveOutcome> {
  const a = move.action;
  switch (a.kind) {
    case 'install_preset': {
      const r = await installPreset(workspaceId, a.preset, { userId });
      return { kind: 'automation', id: r.id, href: `/app/journeys/${r.id}`, message: r.created ? 'Journey created as a draft. Review it and turn it on.' : 'That journey already exists. Opening it.' };
    }
    case 'create_segment': {
      const ws = new mongoose.Types.ObjectId(workspaceId);
      const existing = await Segment.findOne({ workspaceId: ws, name: a.name }).select('_id').lean();
      let id = existing ? String(existing._id) : '';
      if (!id) {
        const count = await Customer.countDocuments(compileSegment(workspaceId, a.match, a.rules));
        const created = await Segment.create({ workspaceId: ws, name: a.name, match: a.match, rules: a.rules, description: describeRules(a.rules, a.match), cachedCount: count, cachedAt: new Date(), createdBy: new mongoose.Types.ObjectId(userId) });
        id = String(created._id);
      }
      return { kind: 'segment', id, href: a.thenCampaign ? `/app/campaigns/new?segment=${id}` : `/app/segments/${id}`, message: 'Segment saved.' };
    }
    case 'block_pincodes': {
      const current = (await getSettings(workspaceId)).cod.blockedPincodes ?? [];
      const next = [...new Set([...current, ...a.pincodes])];
      await updateSettings(workspaceId, 'cod', { blockedPincodes: next });
      return { kind: 'settings', href: '/app/cod', message: `${a.pincodes.length} pincodes added to the COD block list.` };
    }
    case 'navigate':
      return { kind: 'navigate', href: a.href, message: 'Opening.' };
  }
}
