import { describe, it, expect } from 'vitest';
import { createHmac } from 'crypto';
import { verifyOAuthHmac, verifyWebhookHmac } from './hmac';

const SECRET = 'test-secret';

describe('verifyOAuthHmac', () => {
  const sign = (params: Record<string, string>) => {
    const msg = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&');
    return createHmac('sha256', SECRET).update(msg).digest('hex');
  };
  const base = { code: 'abc', shop: 'acme.myshopify.com', state: 'n.x', timestamp: '1700000000' };

  it('accepts a correctly signed redirect regardless of param order', () => {
    const q = new URLSearchParams({ timestamp: base.timestamp, shop: base.shop, hmac: sign(base), code: base.code, state: base.state });
    expect(verifyOAuthHmac(q, SECRET)).toBe(true);
  });
  it('rejects a tampered param', () => {
    const q = new URLSearchParams({ ...base, hmac: sign(base) });
    q.set('shop', 'evil.myshopify.com');
    expect(verifyOAuthHmac(q, SECRET)).toBe(false);
  });
  it('rejects a missing hmac', () => {
    expect(verifyOAuthHmac(new URLSearchParams(base), SECRET)).toBe(false);
  });
});

describe('verifyWebhookHmac', () => {
  const body = '{"id":1,"total_price":"1400.00"}';
  const sig = createHmac('sha256', SECRET).update(body).digest('base64');
  it('accepts the raw body signature', () => {
    expect(verifyWebhookHmac(body, sig, SECRET)).toBe(true);
  });
  it('rejects a re-serialised body', () => {
    expect(verifyWebhookHmac(JSON.stringify(JSON.parse(body), null, 1), sig, SECRET)).toBe(false);
  });
  it('rejects a missing signature', () => {
    expect(verifyWebhookHmac(body, null, SECRET)).toBe(false);
  });
});
