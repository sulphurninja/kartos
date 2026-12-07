import mongoose, { Document, Schema } from 'mongoose';

/**
 * Per-ad facts that are not daily: the creative (thumbnail, title, body),
 * cached so we don't refetch it every hour, and Meta's de-duplicated
 * frequency over the synced window (daily reach can't be summed).
 */
export interface IAdCreative extends Document {
  workspaceId: mongoose.Types.ObjectId;
  adId: string;
  adName?: string;
  campaignId?: string;
  thumbnailUrl?: string;
  title?: string;
  body?: string;
  creativeFetchedAt?: Date;
  creativeError?: string;
  periodFrequency?: number;
  periodReach?: number;
  periodFrom?: string;
  periodTo?: string;
  updatedAt: Date;
  createdAt: Date;
}

const AdCreativeSchema = new Schema<IAdCreative>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    adId: { type: String, required: true },
    adName: String,
    campaignId: String,
    thumbnailUrl: String,
    title: String,
    body: String,
    creativeFetchedAt: Date,
    creativeError: String,
    periodFrequency: Number,
    periodReach: Number,
    periodFrom: String,
    periodTo: String,
  },
  { timestamps: true },
);

AdCreativeSchema.index({ workspaceId: 1, adId: 1 }, { unique: true });

export default (mongoose.models.AdCreative as mongoose.Model<IAdCreative>) ||
  mongoose.model<IAdCreative>('AdCreative', AdCreativeSchema);
