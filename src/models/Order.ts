import mongoose, { Document, Schema } from 'mongoose';

export interface IOrder extends Document {
  workspaceId: mongoose.Types.ObjectId;
  shop: string;
  /** Shopify order id for synced orders, or our own id for hosted checkout. */
  orderId: string;
  source: 'shopify' | 'hosted';
  customerKey?: string;
  placedAt: Date;
  currency: string;
  total: number;
  subtotal?: number;
  discountTotal: number;
  paymentMethod: 'cod' | 'prepaid' | 'unknown';
  financialStatus?: string;
  fulfillmentStatus?: string;
  cancelledAt?: Date | null;
  refundedTotal: number;
  /** RTO = shipped, never accepted by the customer. Set by logistics sync. */
  rto?: boolean;
  itemCount: number;
  utm?: { source?: string; medium?: string; campaign?: string };
  checkoutToken?: string;
  shipping?: { pincode?: string; city?: string; state?: string; address1?: string; address2?: string };
  lineItems?: Array<{ productId?: string; variantId?: string; title: string; qty: number; price: number; sku?: string }>;
  discountCodes?: string[];
  tags?: string[];
  /** Which checkout took the order: GoKwik, Shiprocket, native Shopify... */
  checkoutProvider?: string;
  /** Risk the checkout attached (GoKwik risk flag), or our own score band. */
  risk?: { band?: 'low' | 'medium' | 'high'; score?: number; source?: 'checkout' | 'model'; reasons?: string[] };
  /** COD confirmation state, set by the confirmation automation or a manual action. */
  codConfirmation?: { status: 'pending' | 'confirmed' | 'cancelled' | 'no_response'; at?: Date; channel?: string; error?: string };
  rtoSource?: 'tag' | 'courier' | 'manual' | 'shiprocket';
  /** The checkout's own RTO flag (GoKwik High/Medium/Low), kept apart from Kartos's score in `risk`. */
  providerRisk?: 'low' | 'medium' | 'high';
  /** Shopify order name, e.g. "#1042" (set by the COD handler from order_placed). */
  orderName?: string;
  /** Courier tracking (Shiprocket webhook). */
  awb?: string;
  courierStatus?: string;
  courierStatusAt?: Date;
  deliveredAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const OrderSchema = new Schema<IOrder>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    shop: { type: String, required: true, lowercase: true, trim: true },
    orderId: { type: String, required: true },
    source: { type: String, enum: ['shopify', 'hosted'], default: 'shopify' },
    customerKey: String,
    placedAt: { type: Date, required: true },
    currency: { type: String, default: 'INR' },
    total: { type: Number, default: 0 },
    subtotal: Number,
    discountTotal: { type: Number, default: 0 },
    paymentMethod: { type: String, enum: ['cod', 'prepaid', 'unknown'], default: 'unknown' },
    financialStatus: String,
    fulfillmentStatus: String,
    cancelledAt: Date,
    refundedTotal: { type: Number, default: 0 },
    rto: Boolean,
    itemCount: { type: Number, default: 0 },
    utm: { source: String, medium: String, campaign: String },
    checkoutToken: String,
    shipping: { pincode: String, city: String, state: String, address1: String, address2: String },
    lineItems: [{ productId: String, variantId: String, title: String, qty: Number, price: Number, sku: String, _id: false }],
    discountCodes: [String],
    tags: [String],
    checkoutProvider: String,
    risk: { band: { type: String, enum: ['low', 'medium', 'high'] }, score: Number, source: String, reasons: [String] },
    codConfirmation: { status: { type: String, enum: ['pending', 'confirmed', 'cancelled', 'no_response'] }, at: Date, channel: String, error: String },
    rtoSource: { type: String, enum: ['tag', 'courier', 'manual', 'shiprocket'] },
    providerRisk: { type: String, enum: ['low', 'medium', 'high'] },
    orderName: String,
    awb: String,
    courierStatus: String,
    courierStatusAt: Date,
    deliveredAt: Date,
  },
  { timestamps: true },
);

OrderSchema.index({ workspaceId: 1, shop: 1, orderId: 1 }, { unique: true });
OrderSchema.index({ workspaceId: 1, placedAt: -1 });
OrderSchema.index({ workspaceId: 1, customerKey: 1, placedAt: -1 });
OrderSchema.index({ workspaceId: 1, 'shipping.pincode': 1 });
OrderSchema.index({ workspaceId: 1, discountCodes: 1 });
OrderSchema.index({ workspaceId: 1, orderName: 1 }, { sparse: true });
OrderSchema.index({ workspaceId: 1, awb: 1 }, { sparse: true });
OrderSchema.index({ workspaceId: 1, 'codConfirmation.status': 1, placedAt: -1 });

export default (mongoose.models.Order as mongoose.Model<IOrder>) ||
  mongoose.model<IOrder>('Order', OrderSchema);
