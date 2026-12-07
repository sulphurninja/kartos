/**
 * Shiprocket tracking webhook -> one normalised courier event. Pure.
 * Shiprocket posts e.g. { awb, current_status: "RTO IN TRANSIT", shipment_status,
 * order_id: "1042" | "1042_98765", channel_order_id, current_timestamp: "23 05 2023 11:43:52", is_return }.
 */

export type CourierKind = 'delivered' | 'rto' | 'cancelled' | 'other';

export interface CourierEvent {
  awb?: string;
  status: string;
  kind: CourierKind;
  /** Candidate references to the Shopify order: ids, numbers, names. */
  orderRefs: string[];
  at?: Date;
  courier?: string;
  /** A customer return shipment (reverse pickup), not the forward parcel. */
  isReturn: boolean;
}

type Obj = Record<string, unknown>;
const str = (v: unknown): string | undefined => {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
};

/** RTO in any of its spellings: "RTO INITIATED", "rto_delivered", "Return to Origin". */
export function classifyStatus(status: string): CourierKind {
  const s = status.toUpperCase().replace(/[_-]+/g, ' ');
  if (/(^|\s)RTO(\s|$)|RETURN(ED)? TO ORIGIN/.test(s)) return 'rto';
  if (/^DELIVERED$/.test(s.trim())) return 'delivered';
  if (/CANCEL/.test(s)) return 'cancelled';
  return 'other';
}

/** "23 05 2023 11:43:52" (IST), ISO strings, or epoch. */
export function parseShiprocketTime(v: unknown): Date | undefined {
  if (v == null || v === '') return undefined;
  if (typeof v === 'number') return new Date(v < 1e12 ? v * 1000 : v);
  const s = String(v).trim();
  const m = s.match(/^(\d{1,2})[\s/-](\d{1,2})[\s/-](\d{4})[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m) {
    const [, d, mo, y, h, mi, se] = m;
    const iso = `${y}-${mo!.padStart(2, '0')}-${d!.padStart(2, '0')}T${h!.padStart(2, '0')}:${mi}:${(se ?? '00').padStart(2, '0')}+05:30`;
    const dt = new Date(iso);
    return Number.isNaN(dt.getTime()) ? undefined : dt;
  }
  const dt = new Date(s);
  return Number.isNaN(dt.getTime()) ? undefined : dt;
}

/** Every way the order may be referenced: "#1042", "1042", "1042_98765" -> 1042. */
export function orderRefsFrom(...vals: unknown[]): string[] {
  const out = new Set<string>();
  for (const v of vals) {
    const s = str(v);
    if (!s) continue;
    const clean = s.replace(/^#/, '');
    out.add(clean);
    const head = clean.split(/[_\s]/)[0];
    if (head && head !== clean) out.add(head);
  }
  return [...out];
}

export function parseShiprocketEvent(body: unknown): CourierEvent | null {
  let o = body as Obj;
  if (typeof body === 'string') { try { o = JSON.parse(body); } catch { return null; } }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  if (o.data && typeof o.data === 'object' && !Array.isArray(o.data) && !o.awb && !o.current_status) o = o.data as Obj;

  const status = str(o.current_status) ?? str(o.shipment_status) ?? str(o.status);
  if (!status) return null;
  const isReturn = o.is_return === 1 || o.is_return === '1' || o.is_return === true;
  const kind = classifyStatus(status);
  return {
    awb: str(o.awb) ?? str(o.awb_code),
    status: status.toUpperCase(),
    // A return parcel "DELIVERED" is back at the warehouse, not with the customer.
    kind: isReturn && kind === 'delivered' ? 'other' : kind,
    orderRefs: orderRefsFrom(o.channel_order_id, o.order_id),
    at: parseShiprocketTime(o.current_timestamp ?? o.updated_at ?? o.timestamp),
    courier: str(o.courier_name),
    isReturn,
  };
}
