import mongoose, { Document, Schema } from 'mongoose';

/**
 * A person who can sign in. Identity comes from Google or from Zaptick (SSO);
 * there are no passwords in Kartos. The same email signing in through either
 * provider resolves to one user.
 */
export type AuthProvider = 'google' | 'zaptick';

export interface IUser extends Document {
  email: string;
  name?: string;
  avatarUrl?: string;
  providers: Array<{ provider: AuthProvider; subject: string }>;
  workspaceId: mongoose.Types.ObjectId;
  role: 'owner' | 'admin' | 'member' | 'viewer';
  /** Present once the user has linked a Zaptick workspace. */
  zaptickUserId?: string;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: String,
    avatarUrl: String,
    providers: [{
      provider: { type: String, enum: ['google', 'zaptick'], required: true },
      subject: { type: String, required: true },
      _id: false,
    }],
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    role: { type: String, enum: ['owner', 'admin', 'member', 'viewer'], default: 'owner' },
    zaptickUserId: String,
    lastLoginAt: Date,
  },
  { timestamps: true },
);

UserSchema.index({ 'providers.provider': 1, 'providers.subject': 1 });

export default (mongoose.models.User as mongoose.Model<IUser>) ||
  mongoose.model<IUser>('User', UserSchema);
