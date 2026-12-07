import { dbConnect } from '@/lib/db';
import User, { type AuthProvider } from '@/models/User';
import Workspace from '@/models/Workspace';
import Invite from '@/models/Invite';
import { signSession, type Session } from '@/lib/session';

export interface Identity {
  provider: AuthProvider;
  /** Provider's stable id for this person. */
  subject: string;
  email: string;
  name?: string;
  avatarUrl?: string;
}

/**
 * Find or create the user for a verified identity, and return a signed
 * session token. Matching is by email, so signing in with Google today and
 * Zaptick tomorrow lands on the same account. First sign-in creates a
 * workspace named after the person.
 */
export async function signInWithIdentity(identity: Identity): Promise<string> {
  await dbConnect();
  const email = identity.email.trim().toLowerCase();

  let user = await User.findOne({ email });
  const invite = user ? null : await Invite.findOne({ email, acceptedAt: null, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 });
  if (!user && invite) {
    // Invited: join the inviting workspace instead of creating a new one.
    user = await User.create({
      email,
      name: identity.name,
      avatarUrl: identity.avatarUrl,
      providers: [{ provider: identity.provider, subject: identity.subject }],
      workspaceId: invite.workspaceId,
      role: invite.role === 'owner' ? 'admin' : invite.role,
      lastLoginAt: new Date(),
    });
    invite.acceptedAt = new Date();
    await invite.save();
  } else if (!user) {
    const workspace = await Workspace.create({
      name: identity.name ? `${identity.name}'s workspace` : 'My workspace',
    });
    user = await User.create({
      email,
      name: identity.name,
      avatarUrl: identity.avatarUrl,
      providers: [{ provider: identity.provider, subject: identity.subject }],
      workspaceId: workspace._id,
      role: 'owner',
      lastLoginAt: new Date(),
    });
    workspace.ownerId = user._id;
    await workspace.save();
  } else {
    const linked = user.providers.some(
      (p) => p.provider === identity.provider && p.subject === identity.subject,
    );
    if (!linked) user.providers.push({ provider: identity.provider, subject: identity.subject });
    if (!user.name && identity.name) user.name = identity.name;
    if (!user.avatarUrl && identity.avatarUrl) user.avatarUrl = identity.avatarUrl;
    user.lastLoginAt = new Date();
    await user.save();
  }

  const session: Session = {
    userId: user._id.toString(),
    workspaceId: user.workspaceId.toString(),
    email: user.email,
    name: user.name,
    role: user.role ?? 'owner',
  };
  return signSession(session);
}
