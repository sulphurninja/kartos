import mongoose, { Document, Schema } from 'mongoose';

/**
 * Something Studio made: copy variants (Claude), or an image / video
 * (Higgsfield, generated asynchronously and polled by `pollCreativeJobs`).
 */
export const COPY_CHANNELS = ['meta_ad', 'whatsapp', 'pdp_bullets'] as const;
export type CopyChannel = (typeof COPY_CHANNELS)[number];
export const LANGUAGES = ['en', 'hinglish', 'hi'] as const;
export type Language = (typeof LANGUAGES)[number];
export const FORMATS = ['square', 'portrait', 'story', 'landscape'] as const;
export type Format = (typeof FORMATS)[number];

export interface CopyVariant {
  label?: string;
  primaryText?: string;
  headline?: string;
  description?: string;
  message?: string;
  bullets?: string[];
  cta?: string;
}

export interface ICreative extends Document {
  workspaceId: mongoose.Types.ObjectId;
  kind: 'copy' | 'image' | 'video';
  channel?: CopyChannel;
  language?: Language;
  angle?: string;
  /** The merchant's brief, or the generated prompt for media. */
  brief: string;
  productId?: string;
  productTitle?: string;
  productImage?: string;
  competitorId?: mongoose.Types.ObjectId;
  /** Where the request came from, e.g. "ad:120211…" or "event:66f…". */
  source?: string;
  format?: Format;
  status: 'queued' | 'generating' | 'ready' | 'failed' | 'approved' | 'archived';
  provider: 'anthropic' | 'higgsfield' | 'openai';
  providerModel?: string;
  providerJobId?: string;
  statusUrl?: string;
  output?: { variants?: CopyVariant[]; urls?: string[]; thumbnailUrl?: string };
  /** Provider file expiry; Higgsfield keeps outputs ~7 days. */
  expiresAt?: Date;
  error?: string;
  polls: number;
  /** Live progress for generations Kartos runs itself (OpenAI): the stage, and the latest partial render. */
  progress?: { stage: 'reading' | 'writing' | 'painting' | 'finishing'; preview?: string; at?: Date };
  lastPolledAt?: Date;
  createdBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const CreativeSchema = new Schema<ICreative>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    kind: { type: String, enum: ['copy', 'image', 'video'], required: true },
    channel: { type: String, enum: COPY_CHANNELS },
    language: { type: String, enum: LANGUAGES },
    angle: String,
    brief: { type: String, required: true },
    productId: String,
    productTitle: String,
    productImage: String,
    competitorId: { type: Schema.Types.ObjectId, ref: 'Competitor' },
    source: String,
    format: { type: String, enum: FORMATS },
    status: { type: String, enum: ['queued', 'generating', 'ready', 'failed', 'approved', 'archived'], default: 'queued' },
    provider: { type: String, enum: ['anthropic', 'higgsfield', 'openai'], required: true },
    providerModel: String,
    providerJobId: String,
    statusUrl: String,
    output: Schema.Types.Mixed,
    expiresAt: Date,
    error: String,
    polls: { type: Number, default: 0 },
    progress: Schema.Types.Mixed,
    lastPolledAt: Date,
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

CreativeSchema.index({ workspaceId: 1, createdAt: -1 });
CreativeSchema.index({ workspaceId: 1, kind: 1, createdAt: -1 });
CreativeSchema.index({ provider: 1, status: 1, lastPolledAt: 1 });

export default (mongoose.models.Creative as mongoose.Model<ICreative>) ||
  mongoose.model<ICreative>('Creative', CreativeSchema);
