/**
 * Loyalty arithmetic. Pure, unit-tested; the ledger I/O is in ./ledger.
 */
export interface Program { enabled: boolean; pointsPer100: number; rupeePerPoint: number; minRedeem: number; expiryDays: number }

/** Points earned on an order's net value: floor(value / 100 * rate). */
export function pointsForOrder(value: number, p: Pick<Program, 'pointsPer100'>): number {
  if (!(value > 0) || !(p.pointsPer100 > 0)) return 0;
  return Math.floor((value / 100) * p.pointsPer100);
}

export const rupeesFor = (points: number, p: Pick<Program, 'rupeePerPoint'>) => Math.round(points * p.rupeePerPoint * 100) / 100;

/** Why a redemption is not allowed, or null when it is. */
export function redeemProblem(points: number, balance: number, p: Program): string | null {
  if (!p.enabled) return 'The loyalty program is turned off.';
  if (!Number.isInteger(points) || points <= 0) return 'Enter a whole number of points.';
  if (points < p.minRedeem) return `The minimum redemption is ${p.minRedeem.toLocaleString('en-IN')} points.`;
  if (points > balance) return `Only ${balance.toLocaleString('en-IN')} points are available.`;
  if (!(p.rupeePerPoint > 0)) return 'Set a rupee value per point first.';
  return null;
}

export interface LedgerEvent { ref: string; kind: 'earn' | 'reverse' | 'redeem' | 'adjust' | 'expire'; points: number; at: Date; orderId?: string; expiresAt?: Date | null }

/**
 * Work out which credits have lapsed, first-in-first-out. Debits (redeem,
 * reverse, negative adjust) spend the oldest unexpired points first, except
 * a reversal, which spends the points earned on its own order first. A
 * credit's unspent remainder lapses at its expiresAt.
 *
 * Returns the expiry entries that should exist as of `now`, keyed by the
 * credit's ref. Existing 'expire' entries are ignored as inputs: the result
 * is deterministic from the credits and debits, so it can be re-run safely.
 */
export function planExpiry(events: LedgerEvent[], now: Date): Array<{ lotRef: string; points: number; at: Date }> {
  type Lot = { ref: string; left: number; expiresAt?: Date | null; orderId?: string };
  const lots: Lot[] = [];
  const out: Array<{ lotRef: string; points: number; at: Date }> = [];
  const sorted = events.filter((e) => e.kind !== 'expire').sort((a, b) => a.at.getTime() - b.at.getTime() || (b.points - a.points));

  const lapse = (until: Date) => {
    for (const l of lots) {
      if (l.left > 0 && l.expiresAt && l.expiresAt.getTime() <= until.getTime()) {
        out.push({ lotRef: l.ref, points: l.left, at: l.expiresAt });
        l.left = 0;
      }
    }
  };

  for (const e of sorted) {
    lapse(e.at);
    if (e.points > 0) { lots.push({ ref: e.ref, left: e.points, expiresAt: e.expiresAt, orderId: e.orderId }); continue; }
    let need = -e.points;
    if (e.kind === 'reverse' && e.orderId) {
      const own = lots.find((l) => l.orderId === e.orderId && l.left > 0);
      if (own) { const take = Math.min(own.left, need); own.left -= take; need -= take; }
    }
    for (const l of lots) {
      if (need <= 0) break;
      if (l.left <= 0) continue;
      const take = Math.min(l.left, need);
      l.left -= take;
      need -= take;
    }
  }
  lapse(now);
  return out;
}
