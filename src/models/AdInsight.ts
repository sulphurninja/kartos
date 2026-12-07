import mongoose, { Document, Schema } from 'mongoose';

/**
 * One ad's Meta numbers for one day (ad account timezone), pulled by the
 * hourly sync from /act_<id>/insights?level=ad&time_increment=1. Recent days
 * are re-pulled because Meta keeps restating them as conversions arrive.
 */
export interface IAdInsight extends Document {
  workspaceId: mongoose.Types.ObjectId;
  adAccountId: string;
  date: string; // YYYY-MM-DD
  campaignId: string;
  campaignName?: string;
  adsetId?: string;
  adsetName?: string;
  adId: string;
  adName?: string;
  spend: number;
  impressions: number;
  reach: number;
  frequency: number;
  clicks: number;
  linkClicks: number;
  ctr: number;
  cpm: number;
  purchases: number;
  purchaseValue: number;
  addToCarts: number;
  syncedAt: Date;
}

const AdInsightSchema = new Schema<IAdInsight>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    adAccountId: { type: String, required: true },
    date: { type: String, required: true },
    campaignId: { type: String, required: true },
    campaignName: String,
    adsetId: String,
    adsetName: String,
    adId: { type: String, required: true },
    adName: String,
    spend: { type: Number, default: 0 },
    impressions: { type: Number, default: 0 },
    reach: { type: Number, default: 0 },
    frequency: { type: Number, default: 0 },
    clicks: { type: Number, default: 0 },
    linkClicks: { type: Number, default: 0 },
    ctr: { type: Number, default: 0 },
    cpm: { type: Number, default: 0 },
    purchases: { type: Number, default: 0 },
    purchaseValue: { type: Number, default: 0 },
    addToCarts: { type: Number, default: 0 },
    syncedAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

AdInsightSchema.index({ workspaceId: 1, adId: 1, date: 1 }, { unique: true });
AdInsightSchema.index({ workspaceId: 1, date: -1 });

export default (mongoose.models.AdInsight as mongoose.Model<IAdInsight>) ||
  mongoose.model<IAdInsight>('AdInsight', AdInsightSchema);
