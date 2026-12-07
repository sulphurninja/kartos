import mongoose, { Document, Schema } from 'mongoose';

/** A pending seat. Signing in with the invited email joins the workspace. */
export type Role = 'owner' | 'admin' | 'member' | 'viewer';

export interface IInvite extends Document {
  workspaceId: mongoose.Types.ObjectId;
  email: string;
  role: Role;
  invitedBy?: mongoose.Types.ObjectId;
  expiresAt: Date;
  acceptedAt?: Date;
  createdAt: Date;
}

const InviteSchema = new Schema<IInvite>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    role: { type: String, enum: ['owner', 'admin', 'member', 'viewer'], default: 'member' },
    invitedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    expiresAt: { type: Date, required: true },
    acceptedAt: Date,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

InviteSchema.index({ email: 1, acceptedAt: 1 });
InviteSchema.index({ workspaceId: 1, email: 1 }, { unique: true });

export default (mongoose.models.Invite as mongoose.Model<IInvite>) ||
  mongoose.model<IInvite>('Invite', InviteSchema);
