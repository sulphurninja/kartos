import mongoose, { Document, Schema } from 'mongoose';

/** A discount we created in Shopify. Usage is read back from orders' discount codes. */
export interface IOffer extends Document {
  workspaceId: mongoose.Types.ObjectId;
  shop: string;
  title: string;
  code: string;
  kind: 'percent' | 'fixed' | 'free_shipping';
  value: number;
  minSubtotal?: number;
  usageLimit?: number;
  oncePerCustomer: boolean;
  startsAt: Date;
  endsAt?: Date;
  shopifyId?: string;
  status: 'active' | 'scheduled' | 'expired' | 'disabled' | 'failed';
  purpose?: 'recovery' | 'winback' | 'prepaid' | 'loyalty' | 'general';
  error?: string;
  disabledAt?: Date;
  createdBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const OfferSchema = new Schema<IOffer>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    shop: { type: String, required: true },
    title: { type: String, required: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    kind: { type: String, enum: ['percent', 'fixed', 'free_shipping'], required: true },
    value: { type: Number, default: 0 },
    minSubtotal: Number,
    usageLimit: Number,
    oncePerCustomer: { type: Boolean, default: false },
    startsAt: { type: Date, default: Date.now },
    endsAt: Date,
    shopifyId: String,
    status: { type: String, enum: ['active', 'scheduled', 'expired', 'disabled', 'failed'], default: 'active' },
    purpose: { type: String, enum: ['recovery', 'winback', 'prepaid', 'loyalty', 'general'], default: 'general' },
    error: String,
    disabledAt: Date,
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

OfferSchema.index({ workspaceId: 1, code: 1 }, { unique: true });
OfferSchema.index({ workspaceId: 1, createdAt: -1 });

export default (mongoose.models.Offer as mongoose.Model<IOffer>) ||
  mongoose.model<IOffer>('Offer', OfferSchema);
