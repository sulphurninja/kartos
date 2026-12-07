import mongoose, { Document, Schema } from 'mongoose';

/**
 * The weekly competitor brief: what each rival changed in their ads and
 * catalogue over the period, and the moves Claude suggests in response.
 * `facts` keeps the numbers the brief was written from.
 */
export interface BriefSection {
  competitorId: string;
  name: string;
  summary: string;
  facts: { launched: number; stopped: number; winners: number; offers: string[]; catalogChanges: number };
}

export interface BriefMove { title: string; detail: string; competitorId?: string; adId?: string }

export interface ICompetitorBrief extends Document {
  workspaceId: mongoose.Types.ObjectId;
  periodStart: Date;
  periodEnd: Date;
  headline: string;
  sections: BriefSection[];
  moves: BriefMove[];
  quiet: boolean;
  createdAt: Date;
}

const CompetitorBriefSchema = new Schema<ICompetitorBrief>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    headline: { type: String, required: true },
    sections: { type: Schema.Types.Mixed, default: [] },
    moves: { type: Schema.Types.Mixed, default: [] },
    quiet: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

CompetitorBriefSchema.index({ workspaceId: 1, createdAt: -1 });

export default (mongoose.models.CompetitorBrief as mongoose.Model<ICompetitorBrief>) ||
  mongoose.model<ICompetitorBrief>('CompetitorBrief', CompetitorBriefSchema);
