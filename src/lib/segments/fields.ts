/**
 * Segment fields the builder offers, in merchant words. Pure data, safe on
 * the client. `kind` decides the operators and input shown.
 */
export type FieldKind = 'number' | 'days' | 'tier' | 'boolean' | 'money';

export interface SegmentField { id: string; label: string; kind: FieldKind; help?: string }

export const SEGMENT_FIELDS: SegmentField[] = [
  { id: 'tier', label: 'Customer group', kind: 'tier' },
  { id: 'orders', label: 'Number of orders', kind: 'number' },
  { id: 'spent', label: 'Total spent', kind: 'money' },
  { id: 'aov', label: 'Average order value', kind: 'money' },
  { id: 'lastOrderDays', label: 'Days since last order', kind: 'days' },
  { id: 'firstOrderDays', label: 'Days since first order', kind: 'days' },
  { id: 'codOrders', label: 'Cash-on-delivery orders', kind: 'number' },
  { id: 'rtoOrders', label: 'Orders returned to origin (RTO)', kind: 'number' },
  { id: 'refundedOrders', label: 'Refunded orders', kind: 'number' },
  { id: 'discountedOrders', label: 'Orders with a discount', kind: 'number' },
  { id: 'hasPhone', label: 'Has a phone number', kind: 'boolean', help: 'Needed for WhatsApp' },
  { id: 'hasEmail', label: 'Has an email', kind: 'boolean' },
];

export const OPS_FOR: Record<FieldKind, Array<{ op: string; label: string }>> = {
  number: [{ op: 'gte', label: 'at least' }, { op: 'lte', label: 'at most' }, { op: 'eq', label: 'exactly' }],
  money: [{ op: 'gte', label: 'at least ₹' }, { op: 'lte', label: 'at most ₹' }],
  days: [{ op: 'lte', label: 'within the last' }, { op: 'gte', label: 'more than' }],
  tier: [{ op: 'in', label: 'is any of' }, { op: 'ne', label: 'is not' }],
  boolean: [{ op: 'eq', label: 'is' }],
};
