/**
 * Explainable COD risk score. Pure: every input is passed in, so it can be
 * tested and shown to the merchant line by line. Each signal adds or
 * removes points from a small base; the reasons list is what the merchant
 * reads on the order ("Returned 2 earlier orders", "Pincode RTO 34%").
 */

export type RiskBand = 'low' | 'medium' | 'high';

export interface CodRiskInput {
  orderValue: number;
  /** Store average order value (recent, non-cancelled). */
  storeAov?: number;
  /** This shopper's earlier orders (this one excluded, cancelled excluded). */
  history?: { orders: number; delivered: number; rto: number };
  isFirstOrder: boolean;
  pincode?: string;
  /** RTO stats for the pincode across the store's shipped orders. */
  pincodeStats?: { orders: number; rto: number };
  blockedPincodes?: string[];
  /** The checkout's own risk flag (GoKwik High/Medium/Low/Control). */
  providerRisk?: 'low' | 'medium' | 'high' | 'control';
  address?: { address1?: string; address2?: string; city?: string };
  placedAt: Date;
  timeZone?: string;
  lineItems?: Array<{ title?: string; qty: number; sku?: string; variantId?: string }>;
  phone?: string;
  /** Score at or above which the order is 'high' (settings.cod.highRiskScore). */
  highRiskScore?: number;
}

export interface CodRiskFactor { points: number; reason: string }
export interface CodRiskResult {
  score: number;
  band: RiskBand;
  /** Plain reasons, biggest contribution first. Positive and protective ones both appear. */
  reasons: string[];
  factors: CodRiskFactor[];
}

const BASE = 15;
/** Pincode stats need this many orders before they say anything. */
export const MIN_PINCODE_SAMPLE = 8;
const pct = (f: number) => `${Math.round(f * 100)}%`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function localHour(d: Date, timeZone = 'Asia/Kolkata'): number {
  try {
    return Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone }).format(d)) % 24;
  } catch {
    return d.getUTCHours();
  }
}

/** Address quality: too short, no house number, or only digits. */
export function addressIssues(a?: CodRiskInput['address']): CodRiskFactor[] {
  const text = [a?.address1, a?.address2].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  if (!text) return [{ points: 15, reason: 'No street address' }];
  const out: CodRiskFactor[] = [];
  const letters = text.replace(/[^a-z]/gi, '');
  if (/^[\d\s,./#-]+$/.test(text)) out.push({ points: 12, reason: 'Address is only numbers' });
  else if (text.length < 15 || letters.length < 8) out.push({ points: 10, reason: 'Address is very short' });
  if (!/\d/.test(text)) out.push({ points: 6, reason: 'No house or flat number in the address' });
  return out;
}

export function scoreCodRisk(input: CodRiskInput): CodRiskResult {
  const f: CodRiskFactor[] = [];
  const h = input.history;

  // Shopper history: the strongest signal there is.
  if (h && h.rto > 0) {
    f.push({ points: h.rto >= 2 ? 35 : 22, reason: `Refused ${plural(h.rto, 'earlier order')} (RTO)` });
    const rate = h.orders ? h.rto / h.orders : 0;
    if (h.orders >= 2 && rate >= 0.5) f.push({ points: 10, reason: `RTO on ${pct(rate)} of their orders` });
  }
  if (h && h.delivered > 0 && h.rto === 0) {
    f.push({ points: h.delivered >= 3 ? -25 : -12, reason: `${plural(h.delivered, 'earlier order')} delivered, none returned` });
  }
  if (input.isFirstOrder) f.push({ points: 8, reason: 'First order from this shopper' });

  // Basket.
  if (input.storeAov && input.storeAov > 0 && input.orderValue > 0) {
    const ratio = input.orderValue / input.storeAov;
    if (ratio >= 3) f.push({ points: 15, reason: `Order is ${ratio.toFixed(1)}× your average order` });
    else if (ratio >= 2) f.push({ points: 8, reason: `Order is ${ratio.toFixed(1)}× your average order` });
  }
  const bulk = (input.lineItems ?? []).filter((li) => li.qty >= 4).sort((a, b) => b.qty - a.qty)[0];
  if (bulk) f.push({ points: bulk.qty >= 8 ? 15 : 10, reason: `${bulk.qty} units of ${bulk.title ? `“${bulk.title}”` : 'one item'}` });

  // Where it ships.
  const pin = input.pincode?.trim();
  if (pin && input.blockedPincodes?.includes(pin)) f.push({ points: 30, reason: `Pincode ${pin} is on your COD blocklist` });
  const ps = input.pincodeStats;
  if (pin && ps && ps.orders >= MIN_PINCODE_SAMPLE) {
    const rate = ps.rto / ps.orders;
    if (rate >= 0.35) f.push({ points: 20, reason: `Pincode ${pin} has ${pct(rate)} RTO (${ps.rto}/${ps.orders})` });
    else if (rate >= 0.2) f.push({ points: 10, reason: `Pincode ${pin} has ${pct(rate)} RTO (${ps.rto}/${ps.orders})` });
    else if (rate <= 0.05 && ps.orders >= 20) f.push({ points: -5, reason: `Pincode ${pin} rarely returns (${pct(rate)} RTO)` });
  }
  f.push(...addressIssues(input.address));

  // Checkout's own view.
  if (input.providerRisk === 'high') f.push({ points: 20, reason: 'Checkout flagged it high risk' });
  else if (input.providerRisk === 'medium') f.push({ points: 8, reason: 'Checkout flagged it medium risk' });
  else if (input.providerRisk === 'low') f.push({ points: -5, reason: 'Checkout flagged it low risk' });

  // Contact and timing.
  if (!input.phone) f.push({ points: 15, reason: 'No phone number to confirm on' });
  const hour = localHour(input.placedAt, input.timeZone);
  if (hour >= 0 && hour < 5) f.push({ points: 5, reason: `Placed at ${hour}:00 at night` });

  const score = Math.max(0, Math.min(100, Math.round(BASE + f.reduce((s, x) => s + x.points, 0))));
  const high = Math.max(1, Math.min(100, input.highRiskScore ?? 65));
  const medium = Math.round(high * 0.55);
  const band: RiskBand = score >= high ? 'high' : score >= medium ? 'medium' : 'low';
  const factors = f.sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  return { score, band, reasons: factors.map((x) => x.reason), factors };
}
