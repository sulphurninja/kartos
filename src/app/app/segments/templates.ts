import type { SegmentRule } from '@/models/Segment';

/** One-click starter audiences. Pure data, shared by the page and actions. */
export interface SegmentTemplate { key: string; name: string; blurb: string; match: 'all' | 'any'; rules: SegmentRule[] }

export const SEGMENT_TEMPLATES: SegmentTemplate[] = [
  { key: 'champions', name: 'Champions', blurb: 'Your best, most frequent recent buyers.', match: 'all', rules: [{ field: 'tier', op: 'in', value: ['champion'] }] },
  { key: 'at_risk_high', name: 'At-risk high spenders', blurb: 'Spent ₹5,000+ and going quiet.', match: 'all', rules: [{ field: 'tier', op: 'in', value: ['at_risk', 'cant_lose'] }, { field: 'spent', op: 'gte', value: 5000 }] },
  { key: 'cod_only', name: 'COD-only one-time buyers', blurb: 'One order, paid cash on delivery. Prime for a prepaid nudge.', match: 'all', rules: [{ field: 'orders', op: 'eq', value: 1 }, { field: 'codOrders', op: 'eq', value: 1 }] },
  { key: 'one_time_60', name: 'One-time buyers, 60+ days', blurb: 'Bought once, nothing for two months.', match: 'all', rules: [{ field: 'orders', op: 'eq', value: 1 }, { field: 'lastOrderDays', op: 'gte', value: 60 }] },
  { key: 'discount_seekers', name: 'Discount seekers', blurb: 'Used a discount on two or more orders.', match: 'all', rules: [{ field: 'discountedOrders', op: 'gte', value: 2 }] },
];
