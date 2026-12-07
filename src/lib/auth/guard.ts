import 'server-only';
import { redirect } from 'next/navigation';
import mongoose from 'mongoose';
import { getSession, type Session } from '@/lib/session';
import { dbConnect } from '@/lib/db';

export type Role = NonNullable<Session['role']>;
const RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };

export class ForbiddenError extends Error {
  constructor(message = 'You do not have permission to do that.') { super(message); }
}

export interface WorkspaceContext extends Session {
  role: Role;
  ws: mongoose.Types.ObjectId;
}

/**
 * For server components and server actions. Redirects to login when signed
 * out; throws ForbiddenError when the role is too low. Viewers can read
 * everything but change nothing, so every mutation passes `min: 'member'`.
 */
export async function requireWorkspace(min: Role = 'viewer'): Promise<WorkspaceContext> {
  const session = await getSession();
  if (!session) redirect('/login');
  const role = session.role ?? 'owner';
  if (RANK[role] < RANK[min]) throw new ForbiddenError();
  await dbConnect();
  return { ...session, role, ws: new mongoose.Types.ObjectId(session.workspaceId) };
}

export const canEdit = (role?: Role) => RANK[role ?? 'owner'] >= RANK.member;
export const canAdmin = (role?: Role) => RANK[role ?? 'owner'] >= RANK.admin;

/** Server action result shape shared by every form in the app. */
export type ActionResult<T = undefined> = { ok: true; message?: string; data?: T } | { ok: false; error: string };

/** Wrap a server action body so thrown errors become a friendly result instead of a crash. */
export async function action<T = undefined>(fn: () => Promise<ActionResult<T> | void>): Promise<ActionResult<T>> {
  try {
    return (await fn()) ?? { ok: true };
  } catch (err) {
    if (err && typeof err === 'object' && 'digest' in err && String((err as { digest: unknown }).digest).startsWith('NEXT_REDIRECT')) throw err;
    console.error('[action]', err);
    return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' };
  }
}
