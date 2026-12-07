/**
 * Template variables: the tokens a merchant maps onto a Zaptick template's
 * {{1}}, {{2}}… and how they render for one shopper. Pure and client-safe:
 * the journey builder, campaign form and engine all share it.
 */

export interface MessageContext {
  name?: string;
  cartValue?: number;
  orderName?: string;
  orderId?: string;
  orderTotal?: number;
  items?: string[];
  discountCode?: string;
  storeName?: string;
  cartUrl?: string;
  /** Checkout id, for the tracked recovery link (/r/<id>). */
  checkoutId?: string;
  /** Public origin of the app (APP_URL), for tracked links. */
  linkBase?: string;
  orderStatusUrl?: string;
}

export type TokenScope = 'any' | 'cart' | 'order';

export interface TokenInfo {
  token: string;
  label: string;
  scope: TokenScope;
  /** Used when the value is missing; WhatsApp rejects empty variables. */
  fallback: string;
  example: string;
}

export const TOKENS: TokenInfo[] = [
  { token: 'first_name', label: 'First name', scope: 'any', fallback: 'there', example: 'Priya' },
  { token: 'name', label: 'Full name', scope: 'any', fallback: 'there', example: 'Priya Sharma' },
  { token: 'store_name', label: 'Store name', scope: 'any', fallback: 'our store', example: 'Your store' },
  { token: 'discount_code', label: 'Discount code', scope: 'any', fallback: '', example: 'SAVE10-K3P9QX' },
  { token: 'cart_value', label: 'Cart value', scope: 'cart', fallback: 'your cart', example: '₹1,499' },
  { token: 'items', label: 'Items', scope: 'any', fallback: 'your items', example: 'Kumkumadi serum, Face wash' },
  { token: 'recovery_link', label: 'Recovery link (tracked, works for Shopify and GoKwik)', scope: 'cart', fallback: '', example: 'https://kartos.ai/r/6750c0ffee' },
  { token: 'recovery_code', label: 'Recovery link code (URL button: base …/r/{{1}})', scope: 'cart', fallback: '', example: '6750c0ffee' },
  { token: 'cart_url', label: 'Cart link (full URL)', scope: 'cart', fallback: '', example: 'https://store.in/cart/abc' },
  { token: 'cart_path', label: 'Cart link (path, for URL buttons)', scope: 'cart', fallback: '', example: 'cart/abc' },
  { token: 'order_name', label: 'Order number', scope: 'order', fallback: 'your order', example: '#1042' },
  { token: 'order_total', label: 'Order total', scope: 'order', fallback: 'your order', example: '₹2,198' },
  { token: 'order_id', label: 'Order id (for URL buttons)', scope: 'order', fallback: '', example: '5512345678901' },
  { token: 'order_status_url', label: 'Order status link', scope: 'order', fallback: '', example: 'https://store.in/account' },
];

export const TOKEN_BY_ID: Record<string, TokenInfo> = Object.fromEntries(TOKENS.map((t) => [t.token, t]));

const TOKEN_RE = /\{\{\s*([a-z_]+)\s*\}\}/g;

export const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

function firstName(name?: string): string | undefined {
  const f = name?.trim().split(/\s+/)[0];
  return f ? f[0]!.toUpperCase() + f.slice(1) : undefined;
}

function pathOf(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return `${u.pathname.replace(/^\//, '')}${u.search}` || undefined;
  } catch {
    return url.replace(/^\//, '');
  }
}

function itemsText(items?: string[]): string | undefined {
  const list = (items ?? []).map((s) => s.trim()).filter(Boolean);
  if (!list.length) return undefined;
  const shown = list.slice(0, 3).join(', ');
  return list.length > 3 ? `${shown} +${list.length - 3} more` : shown;
}

/** The raw value of one token, or undefined when the context lacks it. */
export function tokenValue(token: string, ctx: MessageContext): string | undefined {
  switch (token) {
    case 'first_name': return firstName(ctx.name);
    case 'name': return ctx.name?.trim() || undefined;
    case 'store_name': return ctx.storeName?.trim() || undefined;
    case 'discount_code': return ctx.discountCode || undefined;
    case 'cart_value': return ctx.cartValue != null && ctx.cartValue > 0 ? rupees(ctx.cartValue) : undefined;
    case 'items': return itemsText(ctx.items);
    case 'recovery_link': return ctx.checkoutId && ctx.linkBase ? `${ctx.linkBase.replace(/\/$/, '')}/r/${ctx.checkoutId}` : ctx.cartUrl || undefined;
    case 'recovery_code': return ctx.checkoutId || undefined;
    case 'cart_url': return ctx.cartUrl || undefined;
    case 'cart_path': return pathOf(ctx.cartUrl);
    case 'order_name': return ctx.orderName || undefined;
    case 'order_total': return ctx.orderTotal != null && ctx.orderTotal > 0 ? rupees(ctx.orderTotal) : undefined;
    case 'order_id': return ctx.orderId || undefined;
    case 'order_status_url': return ctx.orderStatusUrl || undefined;
    default: return undefined;
  }
}

/** Tokens used in a param string, e.g. "Hi {{first_name}}" → ['first_name']. */
export function tokensIn(param: string): string[] {
  return [...param.matchAll(TOKEN_RE)].map((m) => m[1]!);
}

export interface Rendered { value: string; missing: string[] }

/**
 * Render one param: tokens replaced, literals kept. Missing tokens take their
 * fallback and are reported. WhatsApp rejects newlines, tabs and long runs
 * of spaces in variables, so whitespace is collapsed.
 */
export function renderParam(param: string, ctx: MessageContext): Rendered {
  const missing: string[] = [];
  const out = param.replace(TOKEN_RE, (_, key: string) => {
    const v = tokenValue(key, ctx);
    if (v != null) return v;
    missing.push(key);
    return TOKEN_BY_ID[key]?.fallback ?? '';
  });
  return { value: out.replace(/\s+/g, ' ').trim(), missing };
}

export function renderParams(params: string[] | undefined, ctx: MessageContext): { values: string[]; missing: string[] } {
  const values: string[] = [];
  const missing = new Set<string>();
  for (const p of params ?? []) {
    const r = renderParam(p, ctx);
    values.push(r.value || '-');
    r.missing.forEach((m) => missing.add(m));
  }
  return { values, missing: [...missing] };
}

/** Highest {{n}} in a template body. */
export function placeholderCount(content?: string): number {
  let max = 0;
  for (const m of (content ?? '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]));
  return max;
}

/** Fill a template body with rendered values for a preview. */
export function previewBody(content: string, values: string[]): string {
  return content.replace(/\{\{\s*(\d+)\s*\}\}/g, (all, n: string) => values[Number(n) - 1] ?? all);
}

/** Phone as digits with country code (India default), for matching and sending. */
export function normalizePhone(phone?: string | null): string | undefined {
  if (!phone) return undefined;
  let d = String(phone).replace(/\D/g, '');
  if (!d) return undefined;
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return d.length >= 10 ? d : undefined;
}

/** Spellings a phone may be stored under, for lookups across sources. */
export function phoneVariants(phone?: string | null): string[] {
  const n = normalizePhone(phone);
  if (!n) return phone ? [String(phone)] : [];
  const last10 = n.slice(-10);
  return [...new Set([n, `+${n}`, last10, `0${last10}`, String(phone)])];
}
