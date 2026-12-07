import type mongoose from 'mongoose';
import { TIER_ORDER, type Tier } from '@/lib/rfm/tiers';

/** Shared by the list page and the CSV export so both respect the same filters. */
export interface CustomerQuery { q?: string; tier?: string; sort?: string; page?: string }

export const SORTS = {
  spent: { label: 'Total spent', sort: { 'stats.totalSpent': -1 } },
  orders: { label: 'Orders', sort: { 'stats.ordersCount': -1, 'stats.totalSpent': -1 } },
  last: { label: 'Last order', sort: { 'stats.lastOrderAt': -1 } },
} as const satisfies Record<string, { label: string; sort: Record<string, 1 | -1> }>;
export type SortKey = keyof typeof SORTS;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function customerFilter(ws: mongoose.Types.ObjectId, q: CustomerQuery): Record<string, unknown> {
  const f: Record<string, unknown> = { workspaceId: ws };
  const tier = (TIER_ORDER as string[]).includes(q.tier ?? '') ? (q.tier as Tier) : undefined;
  if (tier) f['rfm.tier'] = tier;
  const term = (q.q ?? '').trim().slice(0, 80);
  if (term) {
    const or: Record<string, unknown>[] = [
      { name: { $regex: escape(term), $options: 'i' } },
      { email: { $regex: escape(term.toLowerCase()) } },
    ];
    const digits = term.replace(/\D/g, '');
    if (digits.length >= 4) or.push({ phone: { $regex: escape(digits) } });
    f.$or = or;
  }
  return f;
}

export const sortFor = (s?: string) => SORTS[(s && s in SORTS ? s : 'spent') as SortKey];
