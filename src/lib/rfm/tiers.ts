/**
 * The nine customer tiers and the plain-English play for each. This table is
 * what makes segmentation understandable: a merchant never sees "R4 F2 M5",
 * they see "Big Spenders" and a one-line reason to act.
 */
export type Tier =
  | 'champion' | 'loyal' | 'big_spender' | 'new' | 'promising'
  | 'at_risk' | 'cant_lose' | 'hibernating' | 'lost';

export interface TierInfo {
  id: Tier;
  label: string;
  /** Who they are, in one line. */
  who: string;
  /** What to do about them, in one line. */
  play: string;
  /** Whether to lead with a discount. Protects margin on people who already buy. */
  discount: 'never' | 'light' | 'targeted' | 'strong';
  /** CSS variable holding this tier's colour. */
  color: string;
}

export const TIERS: Record<Tier, TierInfo> = {
  champion: {
    id: 'champion', label: 'Champions',
    who: 'Bought recently, buy often.',
    play: 'Early access and a referral ask. No discounts needed.',
    discount: 'never', color: 'var(--tier-champion)',
  },
  loyal: {
    id: 'loyal', label: 'Loyal',
    who: 'Regular buyers, still active.',
    play: 'Reward with perks and nudge toward a higher basket.',
    discount: 'light', color: 'var(--tier-loyal)',
  },
  big_spender: {
    id: 'big_spender', label: 'Big spenders',
    who: 'High order value, not yet frequent.',
    play: 'Personal outreach and a concierge offer to build the habit.',
    discount: 'light', color: 'var(--tier-big)',
  },
  new: {
    id: 'new', label: 'New',
    who: 'First order, very recent.',
    play: 'Welcome, then a second-purchase nudge timed to the product cycle.',
    discount: 'light', color: 'var(--tier-new)',
  },
  promising: {
    id: 'promising', label: 'Promising',
    who: 'Recent, low frequency and spend.',
    play: 'Cross-sell a complementary product to deepen the relationship.',
    discount: 'targeted', color: 'var(--tier-promising)',
  },
  at_risk: {
    id: 'at_risk', label: 'At risk',
    who: 'Used to buy often, going quiet.',
    play: 'Win-back on WhatsApp with a capped incentive before they lapse.',
    discount: 'targeted', color: 'var(--tier-risk)',
  },
  cant_lose: {
    id: 'cant_lose', label: "Can't lose",
    who: 'Your best spenders, now cold.',
    play: 'A personal call and your strongest offer. Highest ROI to recover.',
    discount: 'strong', color: 'var(--tier-cant-lose)',
  },
  hibernating: {
    id: 'hibernating', label: 'Hibernating',
    who: 'Low activity for a while.',
    play: 'Low-cost reactivation: email and a new-arrivals nudge.',
    discount: 'targeted', color: 'var(--tier-hibernating)',
  },
  lost: {
    id: 'lost', label: 'Lost',
    who: 'Long gone, never came back.',
    play: 'One last cheap attempt, then suppress to protect sender reputation.',
    discount: 'strong', color: 'var(--tier-lost)',
  },
};

export const TIER_ORDER: Tier[] = [
  'champion', 'loyal', 'big_spender', 'new', 'promising',
  'at_risk', 'cant_lose', 'hibernating', 'lost',
];
