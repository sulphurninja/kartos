import mongoose, { Document, Schema } from 'mongoose';
import type { Tier } from '@/lib/rfm/tiers';

/**
 * One row per shopper per store: the customer graph every Kartos module
 * reads from. Order stats are denormalised here so RFM and segments never
 * need to scan Order. `rfm` is written only by lib/rfm.
 */

export interface ICustomer extends Document {
  workspaceId: mongoose.Types.ObjectId;
  shop: string;
  /** Stable per-store id: Shopify customer id, else phone, else email. */
  customerKey: string;
  shopifyCustomerId?: string;
  zaptickContactId?: string;
  phone?: string;
  email?: string;
  name?: string;

  stats: {
    ordersCount: number;
    totalSpent: number;
    aov: number;
    firstOrderAt?: Date;
    lastOrderAt?: Date;
    codOrders: number;
    rtoOrders: number;
    returnedOrders: number;
    discountedOrders: number;
    /** Mean days between consecutive orders (frequency cadence). */
    avgGapDays?: number;
  };

  rfm?: {
    r: number; f: number; m: number;
    tier: Tier;
    recencyDays: number;
    computedAt: Date;
  };

  createdAt: Date;
  updatedAt: Date;
}

const CustomerSchema = new Schema<ICustomer>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    shop: { type: String, required: true, lowercase: true, trim: true },
    customerKey: { type: String, required: true },
    shopifyCustomerId: String,
    zaptickContactId: String,
    phone: String,
    email: { type: String, lowercase: true, trim: true },
    name: String,
    stats: {
      ordersCount: { type: Number, default: 0 },
      totalSpent: { type: Number, default: 0 },
      aov: { type: Number, default: 0 },
      firstOrderAt: Date,
      lastOrderAt: Date,
      codOrders: { type: Number, default: 0 },
      rtoOrders: { type: Number, default: 0 },
      returnedOrders: { type: Number, default: 0 },
      discountedOrders: { type: Number, default: 0 },
      avgGapDays: Number,
    },
    rfm: {
      r: Number, f: Number, m: Number,
      tier: String,
      recencyDays: Number,
      computedAt: Date,
    },
  },
  { timestamps: true },
);

CustomerSchema.index({ workspaceId: 1, shop: 1, customerKey: 1 }, { unique: true });
CustomerSchema.index({ workspaceId: 1, 'rfm.tier': 1 });
CustomerSchema.index({ workspaceId: 1, phone: 1 });

export default (mongoose.models.Customer as mongoose.Model<ICustomer>) ||
  mongoose.model<ICustomer>('Customer', CustomerSchema);
