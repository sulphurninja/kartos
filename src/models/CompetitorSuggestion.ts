import mongoose, { Document, Schema } from 'mongoose';

/**
 * Brands Kartos suggests a workspace should track. One row per workspace,
 * refreshed weekly. Every suggestion was checked to be a live Shopify store
 * before it was saved, so "Track" always works.
 */
export interface SuggestedBrand {
  name: string;
  domain: string;
  why: string;
  overlap: string;
  products?: number;
  medianPrice?: number;
}

export interface ICompetitorSuggestion extends Document {
  workspaceId: mongoose.Types.ObjectId;
  status: 'running' | 'ready' | 'failed';
  basis?: string;
  items: SuggestedBrand[];
  dismissed: string[];
  error?: string;
  startedAt?: Date;
  finishedAt?: Date;
}

const CompetitorSuggestionSchema = new Schema<ICompetitorSuggestion>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, unique: true },
    status: { type: String, enum: ['running', 'ready', 'failed'], default: 'running' },
    basis: String,
    items: {
      type: [new Schema<SuggestedBrand>({ name: String, domain: String, why: String, overlap: String, products: Number, medianPrice: Number }, { _id: false })],
      default: [],
    },
    dismissed: { type: [String], default: [] },
    error: String,
    startedAt: Date,
    finishedAt: Date,
  },
  { timestamps: true },
);

export default (mongoose.models.CompetitorSuggestion as mongoose.Model<ICompetitorSuggestion>)
  || mongoose.model<ICompetitorSuggestion>('CompetitorSuggestion', CompetitorSuggestionSchema);
