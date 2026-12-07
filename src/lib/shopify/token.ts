import { dbConnect } from '@/lib/db';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import Store from '@/models/Store';
import { shopifyConfig } from './config';

/**
 * The only way to get a usable Admin API token for a shop.
 *
 * Shopify offline tokens are "expiring" (Dec 2025+): the access token lasts
 * about an hour and is renewed with a 90-day refresh token. We refresh five
 * minutes early and serialise refreshes per shop, because a refresh token is
 * single-use and parallel refreshes would burn it.
 */
const LEEWAY_MS = 5 * 60 * 1000;
const inflight = new Map<string, Promise<string>>();

export interface TokenGrant {
  access_token: string;
  scope?: string;
  expires_in?: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
}

async function postToken(shop: string, body: Record<string, string>): Promise<TokenGrant> {
  const res = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(body).toString(),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Shopify token endpoint ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text) as TokenGrant;
}

/** Install callback: authorization code -> expiring offline token. */
export function exchangeCode(shop: string, code: string): Promise<TokenGrant> {
  const { apiKey, apiSecret } = shopifyConfig();
  return postToken(shop, { client_id: apiKey, client_secret: apiSecret, code, expiring: '1' });
}

/** Encrypted fields to $set on the Store for a fresh grant. */
export function grantToStoreFields(grant: TokenGrant, now = Date.now()) {
  return {
    accessTokenEnc: encryptSecret(grant.access_token),
    accessTokenExpiresAt: grant.expires_in ? new Date(now + grant.expires_in * 1000) : undefined,
    ...(grant.refresh_token
      ? {
          refreshTokenEnc: encryptSecret(grant.refresh_token),
          refreshTokenExpiresAt: grant.refresh_token_expires_in
            ? new Date(now + grant.refresh_token_expires_in * 1000)
            : undefined,
        }
      : {}),
    ...(grant.scope ? { scope: grant.scope } : {}),
  };
}

async function refresh(shop: string): Promise<string> {
  await dbConnect();
  const store = await Store.findOne({ shop });
  if (!store) throw new Error(`No store ${shop}`);

  const fresh = store.accessTokenExpiresAt && store.accessTokenExpiresAt.getTime() - Date.now() > LEEWAY_MS;
  if (!store.accessTokenExpiresAt || fresh) return decryptSecret(store.accessTokenEnc);

  if (!store.refreshTokenEnc) throw new Error(`Store ${shop} has an expired token and no refresh token; reinstall needed`);
  const { apiKey, apiSecret } = shopifyConfig();
  const grant = await postToken(shop, {
    client_id: apiKey,
    client_secret: apiSecret,
    grant_type: 'refresh_token',
    refresh_token: decryptSecret(store.refreshTokenEnc),
  });
  await Store.updateOne({ _id: store._id }, { $set: grantToStoreFields(grant) });
  return grant.access_token;
}

export async function getAccessToken(shop: string): Promise<string> {
  const running = inflight.get(shop);
  if (running) return running;
  const p = refresh(shop).finally(() => inflight.delete(shop));
  inflight.set(shop, p);
  return p;
}
