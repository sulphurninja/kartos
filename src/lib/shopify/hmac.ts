import { createHmac, timingSafeEqual } from 'crypto';

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Verify the `hmac` on an OAuth redirect: every param except hmac/signature,
 * sorted by key, joined as k=v with &, HMAC-SHA256 hex with the app secret.
 */
export function verifyOAuthHmac(query: URLSearchParams, secret: string): boolean {
  const hmac = query.get('hmac');
  if (!hmac) return false;
  const message = [...query.entries()]
    .filter(([k]) => k !== 'hmac' && k !== 'signature')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  return safeEqual(createHmac('sha256', secret).update(message, 'utf8').digest('hex'), hmac);
}

/** Verify X-Shopify-Hmac-Sha256 over the RAW body (base64). Never re-serialise the JSON first. */
export function verifyWebhookHmac(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  return safeEqual(createHmac('sha256', secret).update(rawBody, 'utf8').digest('base64'), signature);
}
