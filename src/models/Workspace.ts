import mongoose, { Document, Schema } from 'mongoose';
import type { ThemeId } from '@/lib/brand';

/**
 * The tenant. Every row of merchant data (customers, orders, checkouts,
 * events) carries a workspaceId. One workspace can own several Shopify stores.
 */
export interface IWorkspace extends Document {
  name: string;
  ownerId?: mongoose.Types.ObjectId;
  preferences: { theme?: ThemeId };
  /**
   * Link to the merchant's Zaptick account. Kartos uses Zaptick as its delivery
   * engine (WhatsApp, email, voice) through its public API; it never holds
   * Zaptick's data, only this key.
   */
  zaptick?: {
    apiKeyEncrypted?: string;
    linkedAt?: Date;
  };
  settings: WorkspaceSettings;
  onboarding?: { dismissedAt?: Date };
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Business rules the merchant sets once. Every automation, the COD policy
 * and the agent read these, so they live on the tenant, not on each module.
 */
export interface WorkspaceSettings {
  timezone: string;
  currency: string;
  /** No marketing messages between these hours (local time, 0-23). */
  quietHours: { start: number; end: number };
  /** Max marketing messages one shopper can get in 7 days. */
  frequencyCap: number;
  cod: {
    /** Send a WhatsApp confirmation for every new COD order. */
    confirm: boolean;
    /** Cancel unconfirmed COD orders after this many hours (0 = never). */
    autoCancelHours: number;
    /** Score at or above which an order is treated as high risk (0-100). */
    highRiskScore: number;
    /** Pincodes where COD should be blocked at checkout (enforced by the checkout, e.g. GoKwik). */
    blockedPincodes: string[];
    /** Rough cost of one RTO (two-way shipping + handling), for rupee estimates. */
    rtoCost: number;
    /** Cancel (in Shopify) COD orders still unconfirmed after autoCancelHours. Off = only mark them no_response. */
    autoCancelUnconfirmed?: boolean;
  };
  recovery: { firstNudgeMinutes: number; maxDiscountPct: number };
  loyalty: { enabled: boolean; pointsPer100: number; rupeePerPoint: number; minRedeem: number; expiryDays: number };
  agent: {
    /** Per area: 0 suggests only, 1 asks first, 2 acts on its own within the guardrails. */
    autonomy: Record<string, 0 | 1 | 2>;
    monthlyDiscountBudget: number;
    minMarginPct: number;
  };
  brand: { name?: string; category?: string; voice?: string; audience?: string; usp?: string; colors?: string[] };
}

export const DEFAULT_SETTINGS: WorkspaceSettings = {
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  quietHours: { start: 22, end: 9 },
  frequencyCap: 3,
  cod: { confirm: true, autoCancelHours: 48, highRiskScore: 65, blockedPincodes: [], rtoCost: 180, autoCancelUnconfirmed: false },
  recovery: { firstNudgeMinutes: 30, maxDiscountPct: 10 },
  loyalty: { enabled: false, pointsPer100: 5, rupeePerPoint: 1, minRedeem: 200, expiryDays: 365 },
  agent: { autonomy: { recovery: 2, cod: 1, winback: 1, ads: 0, creatives: 0, offers: 0 }, monthlyDiscountBudget: 50000, minMarginPct: 35 },
  brand: {},
};

const WorkspaceSchema = new Schema<IWorkspace>(
  {
    name: { type: String, required: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User' },
    preferences: {
      theme: { type: String, enum: ['midnight'] },
      mode: { type: String, enum: ['classic', 'nitro'] },
    },
    zaptick: {
      apiKeyEncrypted: String,
      linkedAt: Date,
    },
    settings: { type: Schema.Types.Mixed, default: () => structuredClone(DEFAULT_SETTINGS) },
    onboarding: { dismissedAt: Date },
  },
  { timestamps: true, minimize: false },
);

export default (mongoose.models.Workspace as mongoose.Model<IWorkspace>) ||
  mongoose.model<IWorkspace>('Workspace', WorkspaceSchema);
