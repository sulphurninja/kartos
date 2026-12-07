import mongoose, { Document, Schema } from 'mongoose';

/**
 * One shopper's checkout session, from any checkout: Shopify's own
 * (checkouts/create + checkouts/update webhooks) or GoKwik's Kwik Checkout
 * (abandoned-cart webhook). A session that goes quiet becomes 'abandoned'
 * (cron for Shopify, immediately for GoKwik) and enters the recovery
 * journey. When an order arrives it closes as 'completed', or 'recovered'
 * if we had messaged the shopper after they dropped.
 */
export type CheckoutStatus = 'open' | 'abandoned' | 'recovered' | 'completed' | 'expired';
export type CheckoutStep = 'cart' | 'identify' | 'address' | 'shipping' | 'payment' | 'confirm';
export type CheckoutSource = 'shopify' | 'gokwik' | 'other';
export type Channel = 'whatsapp' | 'email' | 'sms' | 'voice';

export interface ICheckout extends Document {
  workspaceId: mongoose.Types.ObjectId;
  shop: string;
  source: CheckoutSource;
  /**
   * Unique id for the session. Shopify: the checkout token (orders carry it
   * as checkout_token). GoKwik: "gk:<workspace>:<request_id>".
   */
  token: string;
  /** Provider's own id (Shopify checkout id, GoKwik request_id). */
  externalId?: string;
  status: CheckoutStatus;
  step: CheckoutStep;
  /** Provider's raw stage label, e.g. GoKwik drop_stage. */
  dropStage?: string;

  items: Array<{
    productId: string; variantId?: string; title: string;
    qty: number; price: number; image?: string;
  }>;
  currency: string;
  subtotal: number;
  discountTotal: number;
  total: number;
  discountCode?: string;

  customerKey?: string;
  name?: string;
  phone?: string;
  phoneVerified?: boolean;
  email?: string;
  address?: { name?: string; line1?: string; line2?: string; city?: string; state?: string; pincode?: string };
  paymentMethod?: 'cod' | 'prepaid';
  /** Risk score 0-100 set by the checkout policy (higher = riskier). */
  riskScore?: number;
  /** The checkout provider's own RTO flag (GoKwik). 'control' = GoKwik's control group. */
  providerRisk?: 'low' | 'medium' | 'high' | 'control';
  /** Link that drops the shopper back into their checkout. */
  recoveryUrl?: string;

  anonId?: string;
  utm?: { source?: string; medium?: string; campaign?: string };

  lastActivityAt: Date;
  abandonedAt?: Date;
  /** When checkout_abandoned was emitted (idempotency guard). */
  abandonEventAt?: Date;
  completedAt?: Date;
  expiredAt?: Date;
  orderId?: string;
  /** Order value credited to recovery (only when status is 'recovered'). */
  recoveredValue?: number;
  recoveredAt?: Date;

  recovery: Array<{
    step: number;
    channel: Channel;
    sentAt: Date;
    incentive?: number;
    status: 'sent' | 'failed' | 'clicked' | 'converted';
  }>;
  recoveredBy?: Channel;
  /** Taps on the tracked recovery link (/r/<id>). */
  clicks?: number;
  lastClickedAt?: Date;

  /** Inbound payload as received (GoKwik), capped in size, for debugging field mappings. */
  raw?: unknown;

  createdAt: Date;
  updatedAt: Date;
}

const CheckoutSchema = new Schema<ICheckout>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    shop: { type: String, required: true, lowercase: true, trim: true },
    source: { type: String, enum: ['shopify', 'gokwik', 'other'], default: 'shopify' },
    token: { type: String, required: true, unique: true },
    externalId: String,
    status: { type: String, enum: ['open', 'abandoned', 'recovered', 'completed', 'expired'], default: 'open' },
    step: { type: String, enum: ['cart', 'identify', 'address', 'shipping', 'payment', 'confirm'], default: 'cart' },
    dropStage: String,
    items: [{
      productId: String, variantId: String, title: String,
      qty: { type: Number, default: 1 }, price: { type: Number, default: 0 }, image: String,
      _id: false,
    }],
    currency: { type: String, default: 'INR' },
    subtotal: { type: Number, default: 0 },
    discountTotal: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    discountCode: String,
    customerKey: String,
    name: String,
    phone: String,
    phoneVerified: Boolean,
    email: { type: String, lowercase: true, trim: true },
    address: { name: String, line1: String, line2: String, city: String, state: String, pincode: String },
    paymentMethod: { type: String, enum: ['cod', 'prepaid'] },
    riskScore: Number,
    providerRisk: { type: String, enum: ['low', 'medium', 'high', 'control'] },
    recoveryUrl: String,
    anonId: String,
    utm: { source: String, medium: String, campaign: String },
    lastActivityAt: { type: Date, default: Date.now },
    abandonedAt: Date,
    abandonEventAt: Date,
    completedAt: Date,
    expiredAt: Date,
    orderId: String,
    recoveredValue: Number,
    recoveredAt: Date,
    recovery: [{
      step: Number,
      channel: { type: String, enum: ['whatsapp', 'email', 'sms', 'voice'] },
      sentAt: Date,
      incentive: Number,
      status: { type: String, enum: ['sent', 'failed', 'clicked', 'converted'], default: 'sent' },
      _id: false,
    }],
    recoveredBy: { type: String, enum: ['whatsapp', 'email', 'sms', 'voice'] },
    clicks: Number,
    lastClickedAt: Date,
    raw: Schema.Types.Mixed,
  },
  { timestamps: true },
);

CheckoutSchema.index({ workspaceId: 1, shop: 1, status: 1, lastActivityAt: -1 });
// Dashboard: range + filters.
CheckoutSchema.index({ workspaceId: 1, createdAt: -1 });
CheckoutSchema.index({ workspaceId: 1, abandonedAt: -1 });
// Closing a checkout from an order without a token.
CheckoutSchema.index({ workspaceId: 1, phone: 1, lastActivityAt: -1 });
CheckoutSchema.index({ workspaceId: 1, email: 1, lastActivityAt: -1 });
// Cron: find open sessions that have gone quiet.
CheckoutSchema.index({ status: 1, lastActivityAt: 1 });

export default (mongoose.models.Checkout as mongoose.Model<ICheckout>) ||
  mongoose.model<ICheckout>('Checkout', CheckoutSchema);
