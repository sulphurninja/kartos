import mongoose, { Document, Schema } from 'mongoose';
import { EVENT_KINDS, type EventKind } from '@/lib/competitors/diff';

/** One change seen in a competitor's catalogue between two checks. */
export interface ICompetitorEvent extends Document {
  workspaceId: mongoose.Types.ObjectId;
  competitorId: mongoose.Types.ObjectId;
  kind: EventKind;
  productId: string;
  handle?: string;
  title: string;
  productType?: string;
  image?: string;
  before?: number;
  after?: number;
  change?: number;
  at: Date;
}

const CompetitorEventSchema = new Schema<ICompetitorEvent>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    competitorId: { type: Schema.Types.ObjectId, ref: 'Competitor', required: true },
    kind: { type: String, enum: EVENT_KINDS, required: true },
    productId: { type: String, required: true },
    handle: String,
    title: { type: String, required: true },
    productType: String,
    image: String,
    before: Number,
    after: Number,
    change: Number,
    at: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

CompetitorEventSchema.index({ workspaceId: 1, at: -1 });
CompetitorEventSchema.index({ workspaceId: 1, kind: 1, at: -1 });
CompetitorEventSchema.index({ competitorId: 1, at: -1 });
// Events are useful for a season, not forever.
CompetitorEventSchema.index({ at: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 365 });

export default (mongoose.models.CompetitorEvent as mongoose.Model<ICompetitorEvent>) ||
  mongoose.model<ICompetitorEvent>('CompetitorEvent', CompetitorEventSchema);
