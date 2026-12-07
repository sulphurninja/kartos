import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import AuditLog from '@/models/AuditLog';

type Actor = { kind: 'user'; userId: string; label?: string } | { kind: 'agent' | 'system'; label?: string };

/** Fire-and-forget activity log entry. Never throws into the caller. */
export async function audit(workspaceId: string, actor: Actor, action: string, target?: string, detail?: string) {
  try {
    await dbConnect();
    await AuditLog.create({
      workspaceId: new mongoose.Types.ObjectId(workspaceId),
      actor: actor.kind === 'user' ? { kind: 'user', userId: new mongoose.Types.ObjectId(actor.userId), label: actor.label } : actor,
      action,
      target,
      detail,
    });
  } catch (err) {
    console.error('[audit]', err);
  }
}
