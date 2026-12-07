import mongoose, { Document, Schema } from 'mongoose';

/**
 * Append-only points ledger. A customer's balance is the sum of `points`
 * over their entries. Every write carries a `ref` that is unique per
 * workspace, which makes earning, reversing and expiring idempotent:
 *   earn:<orderId>   reverse:<orderId>   expire:<earn ref>   redeem:<uuid>   adjust:<uuid>
 */
export type LedgerKind = 'earn' | 'reverse' | 'redeem' | 'adjust' | 'expire';

export interface ILoyaltyLedger extends Document {
  workspaceId: mongoose.Types.ObjectId;
  shop?: string;
  customerKey: string;
  kind: LedgerKind;
  /** Signed: credits positive, debits negative. */
  points: number;
  ref: string;
  orderId?: string;
  /** Credits only: when unspent points from this entry lapse. */
  expiresAt?: Date;
  /** Credits only: set once expiry has been processed for this entry. */
  expirySettled?: boolean;
  /** Redemptions: the discount code issued and its rupee value. */
  code?: string;
  rupees?: number;
  offerId?: string;
  note?: string;
  by?: { kind: 'user' | 'system'; userId?: mongoose.Types.ObjectId; label?: string };
  at: Date;
}

const LoyaltyLedgerSchema = new Schema<ILoyaltyLedger>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    shop: String,
    customerKey: { type: String, required: true },
    kind: { type: String, enum: ['earn', 'reverse', 'redeem', 'adjust', 'expire'], required: true },
    points: { type: Number, required: true },
    ref: { type: String, required: true },
    orderId: String,
    expiresAt: Date,
    expirySettled: Boolean,
    code: String,
    rupees: Number,
    offerId: String,
    note: String,
    by: { kind: { type: String, enum: ['user', 'system'] }, userId: Schema.Types.ObjectId, label: String },
    at: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

LoyaltyLedgerSchema.index({ workspaceId: 1, ref: 1 }, { unique: true });
LoyaltyLedgerSchema.index({ workspaceId: 1, customerKey: 1, at: 1 });
LoyaltyLedgerSchema.index({ workspaceId: 1, at: -1 });
LoyaltyLedgerSchema.index({ workspaceId: 1, expiresAt: 1, expirySettled: 1 });

export default (mongoose.models.LoyaltyLedger as mongoose.Model<ILoyaltyLedger>) ||
  mongoose.model<ILoyaltyLedger>('LoyaltyLedger', LoyaltyLedgerSchema);
