import mongoose, { Document, Schema } from 'mongoose';
import type { SnapshotProduct } from '@/lib/competitors/diff';

/**
 * A rival brand we watch. Shopify storefronts publish /products.json, so we
 * can snapshot their catalogue and prices without logging in anywhere. Each
 * check diffs against the last snapshot and writes CompetitorEvents.
 */
export type CompetitorProduct = SnapshotProduct;

export interface ICompetitor extends Document {
  workspaceId: mongoose.Types.ObjectId;
  name: string;
  domain: string;
  /** Name to search in the Meta Ad Library, when it differs from `name`. */
  metaPage?: string;
  /** The exact Facebook page whose ads we track (chosen by the merchant). */
  metaPageId?: string;
  metaPageName?: string;
  metaPagePicture?: string;
  /** Ad Library sync state. */
  ads?: {
    status: 'ok' | 'error' | 'pending';
    checkedAt?: Date;
    successAt?: Date;
    nextAt?: Date;
    failures?: number;
    error?: string;
    /** Active ads Meta reports for the page (may exceed what we load). */
    activeTotal?: number;
    /** False when the page has more active ads than one check loads. */
    complete?: boolean;
    /** Why Claude could not analyse ads on the last run (billing, key, outage). */
    aiError?: string;
  };
  platform?: 'shopify' | 'unknown';
  status: 'ok' | 'error' | 'pending';
  lastCheckedAt?: Date;
  lastSuccessAt?: Date;
  lastError?: string;
  /** Consecutive failed checks; drives backoff. */
  failures: number;
  /** Earliest time the next automatic check may run. */
  nextCheckAt?: Date;
  /** True when the 20-page cap cut the catalogue short. */
  truncated?: boolean;
  products: CompetitorProduct[];
  stats?: { products: number; avgPrice: number; medianPrice: number; onSaleShare: number; inStockShare: number; avgDiscount: number };
  createdBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const ProductSchema = new Schema<CompetitorProduct>(
  {
    id: { type: String, required: true },
    title: String,
    handle: String,
    productType: String,
    minPrice: Number,
    maxPrice: Number,
    compareAt: Number,
    available: Boolean,
    image: String,
    createdAt: String,
  },
  { _id: false },
);

const CompetitorSchema = new Schema<ICompetitor>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    name: { type: String, required: true, trim: true },
    domain: { type: String, required: true, lowercase: true, trim: true },
    metaPage: String,
    platform: { type: String, enum: ['shopify', 'unknown'] },
    status: { type: String, enum: ['ok', 'error', 'pending'], default: 'pending' },
    lastCheckedAt: Date,
    lastSuccessAt: Date,
    lastError: String,
    failures: { type: Number, default: 0 },
    nextCheckAt: Date,
    truncated: Boolean,
    products: { type: [ProductSchema], default: [] },
    metaPageId: String,
    metaPageName: String,
    metaPagePicture: String,
    ads: {
      status: { type: String, enum: ['ok', 'error', 'pending'] },
      checkedAt: Date, successAt: Date, nextAt: Date, failures: Number, error: String, activeTotal: Number, complete: Boolean, aiError: String,
    },
    stats: { products: Number, avgPrice: Number, medianPrice: Number, onSaleShare: Number, inStockShare: Number, avgDiscount: Number },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

CompetitorSchema.index({ workspaceId: 1, domain: 1 }, { unique: true });
CompetitorSchema.index({ nextCheckAt: 1 });

export default (mongoose.models.Competitor as mongoose.Model<ICompetitor>) ||
  mongoose.model<ICompetitor>('Competitor', CompetitorSchema);
