import { appUrl } from '@/lib/auth/oauth';
import { adminGraphQL, assertNoUserErrors } from './admin';
import { WEBHOOK_TOPICS } from './config';

/** Subscribe to every topic we need. Idempotent: "already taken" is fine. */
export async function registerWebhooks(shop: string, token: string): Promise<void> {
  const uri = `${appUrl()}/api/shopify/webhooks`;
  for (const topic of WEBHOOK_TOPICS) {
    const data = await adminGraphQL<{
      webhookSubscriptionCreate: { userErrors: Array<{ message: string }> };
    }>(
      shop,
      `mutation Sub($topic: WebhookSubscriptionTopic!, $sub: WebhookSubscriptionInput!) {
        webhookSubscriptionCreate(topic: $topic, webhookSubscription: $sub) {
          webhookSubscription { id }
          userErrors { field message }
        }
      }`,
      { topic, sub: { uri, format: 'JSON' } },
      token,
    );
    const errs = data.webhookSubscriptionCreate.userErrors.filter((e) => !/already been taken/i.test(e.message));
    assertNoUserErrors({ userErrors: errs }, `webhook ${topic}`);
  }
}

export async function fetchShopInfo(shop: string, token: string) {
  const data = await adminGraphQL<{ shop: { name: string; currencyCode: string; ianaTimezone: string } }>(
    shop,
    `{ shop { name currencyCode ianaTimezone } }`,
    undefined,
    token,
  );
  return { name: data.shop.name, currency: data.shop.currencyCode, timezone: data.shop.ianaTimezone };
}
