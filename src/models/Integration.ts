import mongoose, { Document, Schema } from 'mongoose';

/**
 * One connected third-party per workspace and provider. Secrets are stored
 * encrypted (lib/crypto) as one JSON blob and only ever decrypted server-side
 * through lib/integrations. `inboundToken` authenticates webhooks a provider
 * sends us (GoKwik does not sign its webhooks, so the URL itself is the secret).
 */
export const PROVIDERS = ['zaptick', 'gokwik', 'meta', 'higgsfield', 'anthropic', 'shiprocket'] as const;
export type Provider = (typeof PROVIDERS)[number];

export interface IIntegration extends Document {
  workspaceId: mongoose.Types.ObjectId;
  provider: Provider;
  status: 'connected' | 'error' | 'disconnected';
  secretsEnc?: string;
  /** Non-secret settings: ad account id, sender ids, default template names... */
  config: Record<string, unknown>;
  inboundToken?: string;
  connectedAt?: Date;
  connectedBy?: mongoose.Types.ObjectId;
  lastEventAt?: Date;
  lastCheckedAt?: Date;
  lastError?: string;
  eventsReceived: number;
  /** The most recent inbound payload and what we did with it, so real field names can be checked from the UI. */
  lastDelivery?: { at: Date; saved: number; skipped: string[]; payload: unknown };
  createdAt: Date;
  updatedAt: Date;
}

const IntegrationSchema = new Schema<IIntegration>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    provider: { type: String, enum: PROVIDERS, required: true },
    status: { type: String, enum: ['connected', 'error', 'disconnected'], default: 'connected' },
    secretsEnc: String,
    config: { type: Schema.Types.Mixed, default: {} },
    inboundToken: { type: String, index: { unique: true, sparse: true } },
    connectedAt: Date,
    connectedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    lastEventAt: Date,
    lastCheckedAt: Date,
    lastError: String,
    eventsReceived: { type: Number, default: 0 },
    lastDelivery: { type: Schema.Types.Mixed },
  },
  { timestamps: true, minimize: false },
);

IntegrationSchema.index({ workspaceId: 1, provider: 1 }, { unique: true });

export default (mongoose.models.Integration as mongoose.Model<IIntegration>) ||
  mongoose.model<IIntegration>('Integration', IntegrationSchema);
