import { BRAND } from '@/lib/brand';

/**
 * The Shopify custom pixel code merchants paste into
 * Admin → Settings → Customer events → Add custom pixel.
 * It runs in Shopify's sandbox, where `analytics` and `browser` are globals.
 * Pure string builder so it can be tested and shown in the UI.
 */
export function buildPixelSnippet(endpoint: string, key: string, brandName: string = BRAND.name): string {
  return `// ${brandName} storefront pixel. Sends storefront events to ${brandName}.
// Shopify Admin → Settings → Customer events → Add custom pixel → paste → Save → Connect.
const KARTOS_ENDPOINT = ${JSON.stringify(endpoint)};
const KARTOS_KEY = ${JSON.stringify(key)};

let queue = [];
let timer = null;
let sid = null;

async function sessionId() {
  if (sid) return sid;
  try {
    sid = await browser.sessionStorage.getItem('kartos_sid');
    if (!sid) {
      sid = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      await browser.sessionStorage.setItem('kartos_sid', sid);
    }
  } catch (e) {
    sid = sid || Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  return sid;
}

function flush() {
  timer = null;
  if (!queue.length) return;
  const body = JSON.stringify({ k: KARTOS_KEY, e: queue.splice(0, 50) });
  let sent = false;
  try { sent = browser.sendBeacon(KARTOS_ENDPOINT, body); } catch (e) {}
  Promise.resolve(sent).then((ok) => {
    if (!ok) fetch(KARTOS_ENDPOINT, { method: 'POST', body: body, keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain' } }).catch(() => {});
  });
  if (queue.length) timer = setTimeout(flush, 0);
}

async function push(item, now) {
  item.sid = await sessionId();
  queue.push(item);
  if (now || queue.length >= 20) { if (timer) clearTimeout(timer); flush(); }
  else if (!timer) timer = setTimeout(flush, 400);
}

function base(event) {
  const ctx = event.context || {};
  const doc = ctx.document || {};
  const nav = ctx.navigator || {};
  return {
    id: event.id, name: event.name, ts: event.timestamp, cid: event.clientId,
    url: (doc.location && doc.location.href) || '', ref: doc.referrer || '', ua: nav.userAgent || '',
  };
}
const amount = (m) => (m && typeof m.amount === 'number' ? m.amount : undefined);
const variantInfo = (v) => {
  v = v || {};
  const p = v.product || {};
  return { id: p.id, variantId: v.id, title: p.title, price: amount(v.price), type: p.type || undefined };
};
const checkoutInfo = (c, withContact) => {
  c = c || {};
  const order = c.order || {};
  const out = { token: c.token, orderId: order.id, total: amount(c.totalPrice), currency: c.currencyCode, items: (c.lineItems || []).length };
  if (withContact) {
    out.email = c.email || undefined;
    out.phone = c.phone || (c.shippingAddress && c.shippingAddress.phone) || (c.billingAddress && c.billingAddress.phone) || undefined;
    out.customerId = (order.customer && order.customer.id) || undefined;
  }
  return out;
};

analytics.subscribe('page_viewed', (e) => push(base(e)));
analytics.subscribe('product_viewed', (e) => push(Object.assign(base(e), { product: variantInfo(e.data && e.data.productVariant) })));
analytics.subscribe('product_added_to_cart', (e) => {
  const line = (e.data && e.data.cartLine) || {};
  push(Object.assign(base(e), { product: variantInfo(line.merchandise), qty: line.quantity }), true);
});
analytics.subscribe('search_submitted', (e) => push(Object.assign(base(e), { query: ((e.data && e.data.searchResult && e.data.searchResult.query) || '').slice(0, 200) })));
analytics.subscribe('checkout_started', (e) => push(Object.assign(base(e), { checkout: checkoutInfo(e.data && e.data.checkout, false) }), true));
analytics.subscribe('checkout_contact_info_submitted', (e) => push(Object.assign(base(e), { checkout: checkoutInfo(e.data && e.data.checkout, true) }), true));
analytics.subscribe('checkout_completed', (e) => push(Object.assign(base(e), { checkout: checkoutInfo(e.data && e.data.checkout, true) }), true));
`;
}
