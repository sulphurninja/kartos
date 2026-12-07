import mongoose, { Document, Schema } from 'mongoose';

/**
 * A connected storefront. Kartos is its own Shopify app, so the tokens here
 * belong to Kartos, never to Zaptick. Tokens are encrypted at rest
 * (lib/crypto) and Shopify offline tokens expire hourly, so read them only
 * through lib/shopify/token.
 */
export interface IStore extends Document {
  workspaceId: mongoose.Types.ObjectId;
  platform: 'shopify';
  /** e.g. "acme.myshopify.com" */
  shop: string;
  accessTokenEnc: string;
  accessTokenExpiresAt?: Date;
  refreshTokenEnc?: string;
  refreshTokenExpiresAt?: Date;
  scope: string;
  /** Per-store secret that authenticates storefront pixel events. */
  pixelToken: string;
  currency?: string;
  name?: string;
  timezone?: string;
  /** Last time RFM tiers were recomputed for this store (debounces webhook bursts). */
  rfmComputedAt?: Date;
  sync: {
    /** running = Shopify is exporting; importing = we are reading the export. */
    status: 'idle' | 'running' | 'importing' | 'done' | 'failed';
    bulkOperationId?: string;
    startedAt?: Date;
    finishedAt?: Date;
    ordersImported?: number;
    error?: string;
  };
  installedAt: Date;
  uninstalledAt?: Date;
  lastWebhookAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const StoreSchema = new Schema<IStore>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    platform: { type: String, enum: ['shopify'], default: 'shopify' },
    shop: { type: String, required: true, unique: true, lowercase: true, trim: true },
    accessTokenEnc: { type: String, required: true },
    accessTokenExpiresAt: Date,
    refreshTokenEnc: String,
    refreshTokenExpiresAt: Date,
    scope: { type: String, default: '' },
    pixelToken: { type: String, required: true },
    currency: String,
    name: String,
    timezone: String,
    sync: {
      status: { type: String, enum: ['idle', 'running', 'importing', 'done', 'failed'], default: 'idle' },
      bulkOperationId: String,
      startedAt: Date,
      finishedAt: Date,
      ordersImported: Number,
      error: String,
    },
    rfmComputedAt: Date,
    installedAt: { type: Date, default: Date.now },
    uninstalledAt: Date,
    lastWebhookAt: Date,
  },
  { timestamps: true },
);

export default (mongoose.models.Store as mongoose.Model<IStore>) ||
  mongoose.model<IStore>('Store', StoreSchema);
