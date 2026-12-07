import mongoose, { Document, Schema } from 'mongoose';

/**
 * Raw storefront behaviour (page views, product views, add to cart, search,
 * checkout steps) from the Shopify custom pixel via POST /api/collect.
 * Short-lived by design: a TTL index drops rows after 90 days. Long-term
 * analytics should move to a columnar store once volume justifies it; the
 * shape here is already flat enough to export as-is.
 */
export const EVENT_TYPES = [
  'page_view', 'product_view', 'collection_view', 'search',
  'add_to_cart', 'remove_from_cart', 'checkout_started',
  'checkout_step', 'payment_failed', 'order_placed',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface ITrackedEvent extends Document {
  workspaceId: mongoose.Types.ObjectId;
  shop: string;
  /** Shopify's pixel clientId: one per browser. */
  anonId: string;
  /** Per-tab session id from the pixel, else anonId + IST day. */
  sessionId?: string;
  /** Shopify's event id, for de-duplication of retried batches. */
  eventId?: string;
  /** Linked from checkout contact info (sc:/ph:/em:). Server-side only; never returned by the collector. */
  customerKey?: string;
  type: EventType;
  props?: Record<string, unknown>;
  url?: string;
  path?: string;
  referrer?: string;
  /** External referrer host, if any (self-referrals dropped). */
  referrerHost?: string;
  /** utm_source, else external referrer host, else "direct". */
  source?: string;
  utm?: { source?: string; medium?: string; campaign?: string };
  device?: 'mobile' | 'desktop' | 'tablet';
  ts: Date;
}

const TrackedEventSchema = new Schema<ITrackedEvent>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    shop: { type: String, required: true, lowercase: true, trim: true },
    anonId: { type: String, required: true },
    sessionId: String,
    eventId: String,
    customerKey: String,
    type: { type: String, required: true, enum: EVENT_TYPES },
    props: Schema.Types.Mixed,
    url: String,
    path: String,
    referrer: String,
    referrerHost: String,
    source: String,
    utm: { source: String, medium: String, campaign: String },
    device: { type: String, enum: ['mobile', 'desktop', 'tablet'] },
    ts: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

TrackedEventSchema.index({ ts: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });
TrackedEventSchema.index({ workspaceId: 1, shop: 1, anonId: 1, ts: -1 });
TrackedEventSchema.index({ workspaceId: 1, type: 1, ts: -1 });
TrackedEventSchema.index({ workspaceId: 1, ts: -1 });
TrackedEventSchema.index({ workspaceId: 1, eventId: 1 }, { unique: true, partialFilterExpression: { eventId: { $type: 'string' } } });

export default (mongoose.models.TrackedEvent as mongoose.Model<ITrackedEvent>) ||
  mongoose.model<ITrackedEvent>('TrackedEvent', TrackedEventSchema);
