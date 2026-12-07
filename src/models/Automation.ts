import mongoose, { Document, Schema } from 'mongoose';

/**
 * A journey: a trigger plus an ordered list of steps. Runs (one per shopper
 * per entry) live in AutomationRun and are advanced by the scheduler
 * (lib/automation/engine). Steps are plain data so the builder UI, the
 * agent and presets all produce the same shape.
 */
export const TRIGGERS = [
  'checkout_abandoned',   // Shopify or GoKwik cart left behind
  'order_placed',         // any new order
  'cod_order_placed',     // new cash-on-delivery order (confirmation flows)
  'order_fulfilled',      // shipped
  'first_order',          // a customer's first order
  'tier_entered',         // customer moved into an RFM tier (config.tier)
  'days_since_order',     // N days after an order (replenishment, review asks)
] as const;
export type TriggerType = (typeof TRIGGERS)[number];

export const STEP_KINDS = ['wait', 'message', 'condition', 'tag_order', 'exit'] as const;
export const CONDITION_CHECKS = ['has_ordered_since_entry', 'is_cod', 'cart_value_above', 'risk_is'] as const;
export type ConditionCheck = (typeof CONDITION_CHECKS)[number];

export interface WaitStep { id: string; kind: 'wait'; minutes: number }
export interface MessageStep {
  id: string;
  kind: 'message';
  channel: 'whatsapp' | 'email' | 'sms';
  /** Zaptick template name; blank until the merchant picks one. */
  template: string;
  language?: string;
  /** Ordered values for {{1}}, {{2}}…: tokens like {{first_name}}, literals, or both. */
  params?: string[];
  /** Dynamic URL button suffix (Zaptick btn_url_0), e.g. {{cart_path}}. */
  buttonUrl?: string;
  /** A literal code, or 'auto:<percent>' to mint a single-use Shopify code per shopper. */
  discountCode?: string;
}
export interface ConditionStep {
  id: string;
  kind: 'condition';
  check: ConditionCheck;
  value?: string | number;
  /** The outcome needed to carry on (default true). */
  expect?: boolean;
  /** What happens when the check does not give `expect`. 'continue' is a no-op kept for old rows. */
  ifFalse: 'exit' | 'skip' | 'continue';
}
export interface TagOrderStep { id: string; kind: 'tag_order'; tag: string }
export interface ExitStep { id: string; kind: 'exit' }
export type Step = WaitStep | MessageStep | ConditionStep | TagOrderStep | ExitStep;

export interface StepStat { reached: number; sent: number; failed: number; skipped: number }

export interface IAutomation extends Document {
  workspaceId: mongoose.Types.ObjectId;
  name: string;
  description?: string;
  preset?: string;
  trigger: { type: TriggerType; config?: Record<string, unknown> };
  steps: Step[];
  status: 'draft' | 'active' | 'paused';
  /** Stop a run as soon as the shopper orders (recovery flows). Also what makes conversions count. */
  exitOnOrder: boolean;
  /** 0-0.5: share of entrants held out with no messages, to prove lift. */
  holdout: number;
  stats: {
    entered: number; completed: number; converted: number; revenue: number; messagesSent: number; failed: number;
    skipped: number; heldOut: number; heldOutConverted: number; heldOutRevenue: number;
  };
  /** Per step id. */
  stepStats?: Record<string, StepStat>;
  activatedAt?: Date;
  createdBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const AutomationSchema = new Schema<IAutomation>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    name: { type: String, required: true, trim: true },
    description: String,
    preset: String,
    trigger: { type: { type: String, enum: TRIGGERS, required: true }, config: Schema.Types.Mixed },
    steps: { type: [Schema.Types.Mixed] as unknown as Step[], default: [] },
    status: { type: String, enum: ['draft', 'active', 'paused'], default: 'draft' },
    exitOnOrder: { type: Boolean, default: true },
    holdout: { type: Number, default: 0, min: 0, max: 0.5 },
    stats: {
      entered: { type: Number, default: 0 },
      completed: { type: Number, default: 0 },
      converted: { type: Number, default: 0 },
      revenue: { type: Number, default: 0 },
      messagesSent: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 },
      heldOut: { type: Number, default: 0 },
      heldOutConverted: { type: Number, default: 0 },
      heldOutRevenue: { type: Number, default: 0 },
    },
    stepStats: { type: Schema.Types.Mixed, default: {} },
    activatedAt: Date,
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, minimize: false },
);

AutomationSchema.index({ workspaceId: 1, status: 1, 'trigger.type': 1 });
AutomationSchema.index({ workspaceId: 1, preset: 1 });

export default (mongoose.models.Automation as mongoose.Model<IAutomation>) ||
  mongoose.model<IAutomation>('Automation', AutomationSchema);
