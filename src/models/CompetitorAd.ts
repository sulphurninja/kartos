import mongoose, { Document, Schema } from 'mongoose';

/**
 * One ad from a competitor's Facebook page, as read from the public Meta Ad
 * Library. `firstSeenAt`/`lastSeenAt` are ours; `startedAt` is Meta's. An ad
 * is marked ended when a complete check no longer lists it as active.
 * `analysis` is Claude's read of the creative and copy.
 */
export const AD_ANGLES = [
  'offer', 'problem_solution', 'social_proof', 'ugc_testimonial', 'founder_story', 'ingredient_science',
  'before_after', 'comparison', 'lifestyle', 'product_demo', 'festive_seasonal', 'launch', 'other',
] as const;
export type AdAngle = (typeof AD_ANGLES)[number];

export const OFFER_KINDS = ['percent_off', 'flat_off', 'bogo', 'free_gift', 'free_shipping', 'bundle', 'cashback', 'none'] as const;
export type OfferKind = (typeof OFFER_KINDS)[number];

export interface AdAnalysis {
  hook: string;
  angle: AdAngle;
  offer: { kind: OfferKind; text: string | null; percent: number | null };
  product: string | null;
  audience: string;
  whyItWorks: string;
  counterIdea: string;
  language: string;
}

export interface ICompetitorAd extends Document {
  workspaceId: mongoose.Types.ObjectId;
  competitorId: mongoose.Types.ObjectId;
  adArchiveId: string;
  pageId: string;
  active: boolean;
  startedAt?: Date;
  endedAt?: Date;
  firstSeenAt: Date;
  lastSeenAt: Date;
  platforms: string[];
  format: string;
  variants: number;
  body?: string;
  title?: string;
  cta?: string;
  linkUrl?: string;
  caption?: string;
  images: string[];
  videoPreview?: string;
  videoUrl?: string;
  cards: number;
  analysis?: AdAnalysis;
  analyzedAt?: Date;
  analysisError?: string;
  createdAt: Date;
  updatedAt: Date;
}

const CompetitorAdSchema = new Schema<ICompetitorAd>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    competitorId: { type: Schema.Types.ObjectId, ref: 'Competitor', required: true },
    adArchiveId: { type: String, required: true },
    pageId: { type: String, required: true },
    active: { type: Boolean, default: true },
    startedAt: Date,
    endedAt: Date,
    firstSeenAt: { type: Date, required: true },
    lastSeenAt: { type: Date, required: true },
    platforms: { type: [String], default: [] },
    format: { type: String, default: 'IMAGE' },
    variants: { type: Number, default: 1 },
    body: String,
    title: String,
    cta: String,
    linkUrl: String,
    caption: String,
    images: { type: [String], default: [] },
    videoPreview: String,
    videoUrl: String,
    cards: { type: Number, default: 0 },
    analysis: {
      hook: String,
      angle: { type: String, enum: AD_ANGLES },
      offer: { kind: { type: String, enum: OFFER_KINDS }, text: String, percent: Number },
      product: String,
      audience: String,
      whyItWorks: String,
      counterIdea: String,
      language: String,
    },
    analyzedAt: Date,
    analysisError: String,
  },
  { timestamps: true },
);

CompetitorAdSchema.index({ competitorId: 1, adArchiveId: 1 }, { unique: true });
CompetitorAdSchema.index({ workspaceId: 1, competitorId: 1, active: 1, startedAt: 1 });
CompetitorAdSchema.index({ workspaceId: 1, firstSeenAt: -1 });

export default (mongoose.models.CompetitorAd as mongoose.Model<ICompetitorAd>) ||
  mongoose.model<ICompetitorAd>('CompetitorAd', CompetitorAdSchema);
