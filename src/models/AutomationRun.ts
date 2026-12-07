import mongoose, { Document, Schema } from 'mongoose';

/** One shopper's trip through one automation. Advanced by the scheduler. */
export interface RunSubject {
  customerKey?: string; phone?: string; email?: string; name?: string;
  orderId?: string; orderName?: string; checkoutId?: mongoose.Types.ObjectId; checkoutToken?: string;
  value?: number; recoveryUrl?: string; isCod?: boolean; risk?: string; tier?: string; shop?: string;
  /** Code minted for this run by an 'auto:' discount step, reused by later steps and retries. */
  discountCode?: string;
}

export interface IAutomationRun extends Document {
  workspaceId: mongoose.Types.ObjectId;
  automationId: mongoose.Types.ObjectId;
  /** Idempotency: one run per automation per subject (checkout, order...). */
  dedupeKey: string;
  subject: RunSubject;
  /**
   * waiting/running: in flight. completed/exited/failed: done.
   * holdout: in the control group; sends nothing, still counts conversions.
   */
  status: 'waiting' | 'running' | 'completed' | 'exited' | 'failed' | 'holdout';
  holdout: boolean;
  stepIndex: number;
  nextAt: Date;
  enteredAt: Date;
  /** An order before this moment counts as a conversion (same window for both arms). */
  attributeUntil?: Date;
  converted?: { orderId: string; value: number; at: Date };
  exitReason?: string;
  log: Array<{ at: Date; stepId?: string; event: string; detail?: string }>;
  lockedUntil?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const AutomationRunSchema = new Schema<IAutomationRun>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    automationId: { type: Schema.Types.ObjectId, ref: 'Automation', required: true },
    dedupeKey: { type: String, required: true },
    subject: {
      customerKey: String, phone: String, email: String, name: String,
      orderId: String, orderName: String, checkoutId: { type: Schema.Types.ObjectId, ref: 'Checkout' }, checkoutToken: String,
      value: Number, recoveryUrl: String, isCod: Boolean, risk: String, tier: String, shop: String, discountCode: String,
    },
    status: { type: String, enum: ['waiting', 'running', 'completed', 'exited', 'failed', 'holdout'], default: 'waiting' },
    holdout: { type: Boolean, default: false },
    stepIndex: { type: Number, default: 0 },
    nextAt: { type: Date, default: Date.now },
    enteredAt: { type: Date, default: Date.now },
    attributeUntil: Date,
    converted: { orderId: String, value: Number, at: Date },
    exitReason: String,
    log: [{ at: Date, stepId: String, event: String, detail: String, _id: false }],
    lockedUntil: Date,
  },
  { timestamps: true },
);

AutomationRunSchema.index({ automationId: 1, dedupeKey: 1 }, { unique: true });
AutomationRunSchema.index({ status: 1, nextAt: 1 });
AutomationRunSchema.index({ automationId: 1, enteredAt: -1 });
AutomationRunSchema.index({ workspaceId: 1, 'subject.customerKey': 1, status: 1 });
AutomationRunSchema.index({ workspaceId: 1, 'subject.phone': 1, status: 1 });
AutomationRunSchema.index({ workspaceId: 1, 'subject.checkoutToken': 1 }, { sparse: true });

export default (mongoose.models.AutomationRun as mongoose.Model<IAutomationRun>) ||
  mongoose.model<IAutomationRun>('AutomationRun', AutomationRunSchema);
