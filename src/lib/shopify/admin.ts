import { SHOPIFY_API_VERSION } from './config';
import { getAccessToken } from './token';

export class ShopifyError extends Error {
  constructor(message: string, readonly status?: number, readonly details?: unknown) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Admin GraphQL call. Retries on 429/5xx and on cost THROTTLED errors with
 * backoff; anything else surfaces immediately. Pass `token` only right after
 * OAuth, before the store row exists; otherwise the token manager is used.
 */
export async function adminGraphQL<T>(
  shop: string,
  query: string,
  variables?: Record<string, unknown>,
  token?: string,
): Promise<T> {
  const url = `https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': token ?? (await getAccessToken(shop)),
      },
      body: JSON.stringify({ query, variables }),
    });

    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await sleep(500 * 2 ** attempt);
      continue;
    }
    const body = (await res.json().catch(() => null)) as { data?: T; errors?: Array<{ message: string; extensions?: { code?: string } }> } | null;
    if (!res.ok) throw new ShopifyError(`Shopify GraphQL ${res.status}`, res.status, body);

    const throttled = body?.errors?.some((e) => e.extensions?.code === 'THROTTLED');
    if (throttled && attempt < 4) {
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (body?.errors?.length) throw new ShopifyError(body.errors.map((e) => e.message).join('; '), res.status, body.errors);
    if (!body?.data) throw new ShopifyError('Shopify GraphQL returned no data', res.status, body);
    return body.data;
  }
}

/** Throw if a mutation payload carries userErrors. */
export function assertNoUserErrors(payload: { userErrors?: Array<{ message: string }> } | null | undefined, what: string) {
  const errs = payload?.userErrors ?? [];
  if (errs.length) throw new ShopifyError(`${what}: ${errs.map((e) => e.message).join('; ')}`);
}
