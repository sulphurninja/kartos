import mongoose, { Document, Schema } from 'mongoose';

/** A one-off broadcast to a segment or tier, sent in batches by the scheduler. */
export interface ICampaign extends Document {
  workspaceId: mongoose.Types.ObjectId;
  name: string;
  channel: 'whatsapp' | 'email' | 'sms';
  audience: { kind: 'segment' | 'tier' | 'all'; segmentId?: mongoose.Types.ObjectId; tier?: string; label?: string };
  template: string;
  language?: string;
  params: string[];
  /** Dynamic URL button suffix (btn_url_0). */
  buttonUrl?: string;
  discountCode?: string;
  /**
   * draft → scheduled → sending → sent. paused keeps the cursor and can resume;
   * cancelled stops for good. Quiet hours push scheduledAt forward while sending.
   */
  status: 'draft' | 'scheduled' | 'sending' | 'paused' | 'sent' | 'failed' | 'cancelled';
  scheduledAt?: Date;
  startedAt?: Date;
  finishedAt?: Date;
  /** Resume point for batched sending (last customer _id handled, ascending). */
  cursor?: string;
  lockedUntil?: Date;
  lastError?: string;
  counts: { audience: number; sent: number; failed: number; skipped: number; converted: number; revenue: number };
  attributionDays: number;
  createdBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const CampaignSchema = new Schema<ICampaign>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    name: { type: String, required: true, trim: true },
    channel: { type: String, enum: ['whatsapp', 'email', 'sms'], default: 'whatsapp' },
    audience: { kind: { type: String, enum: ['segment', 'tier', 'all'] }, segmentId: Schema.Types.ObjectId, tier: String, label: String },
    template: { type: String, required: true },
    language: String,
    params: { type: [String], default: [] },
    buttonUrl: String,
    discountCode: String,
    status: { type: String, enum: ['draft', 'scheduled', 'sending', 'paused', 'sent', 'failed', 'cancelled'], default: 'draft' },
    scheduledAt: Date,
    startedAt: Date,
    finishedAt: Date,
    cursor: String,
    lockedUntil: Date,
    lastError: String,
    counts: {
      audience: { type: Number, default: 0 }, sent: { type: Number, default: 0 }, failed: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 }, converted: { type: Number, default: 0 }, revenue: { type: Number, default: 0 },
    },
    attributionDays: { type: Number, default: 7 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

CampaignSchema.index({ status: 1, scheduledAt: 1 });
CampaignSchema.index({ workspaceId: 1, createdAt: -1 });

export default (mongoose.models.Campaign as mongoose.Model<ICampaign>) ||
  mongoose.model<ICampaign>('Campaign', CampaignSchema);
