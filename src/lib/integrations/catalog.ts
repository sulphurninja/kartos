/**
 * Every integration the product knows about, in one place. The Integrations
 * page, setup forms and gating ("connect X to unlock this") all read this.
 * Pure data: safe to import from client components.
 */
export type IntegrationId = 'shopify' | 'zaptick' | 'gokwik' | 'meta' | 'higgsfield' | 'anthropic' | 'shiprocket';

export interface Field { key: string; label: string; secret?: boolean; placeholder?: string; help?: string; optional?: boolean }

export interface IntegrationInfo {
  id: IntegrationId;
  name: string;
  category: 'Store' | 'Messaging' | 'Checkout' | 'Ads' | 'AI' | 'Logistics';
  color: string;
  summary: string;
  unlocks: string[];
  /** Fields the merchant pastes in. Empty for OAuth/webhook-only integrations. */
  fields: Field[];
  /** Receives events from the provider at a per-workspace URL. */
  inbound?: boolean;
  /** How much of the product depends on it: drives setup order and grouping. */
  tier: 'essential' | 'recommended' | 'optional';
  /** Why to connect it next, in one line (setup band). */
  nextReason: string;
  /** How it connects, shown before it is connected. */
  how: string;
  docs?: string;
}

export const INTEGRATIONS: IntegrationInfo[] = [
  {
    id: 'shopify', how: 'One-click install from Shopify', name: 'Shopify', category: 'Store', color: '#95BF47', tier: 'essential', nextReason: 'Everything starts with your orders and customers.',
    summary: 'Orders, customers, products and abandoned checkouts, synced live.',
    unlocks: ['Customers and segments', 'Revenue analytics', 'COD and RTO analysis', 'Discount codes'],
    fields: [],
  },
  {
    id: 'zaptick', how: 'API key + reply webhook', name: 'Zaptick', category: 'Messaging', color: '#064E3B', tier: 'essential', nextReason: 'Sends the WhatsApp messages that recover carts and confirm COD.',
    summary: 'Sends WhatsApp templates for recovery, COD confirmation, journeys and campaigns.',
    unlocks: ['Checkout recovery', 'COD confirmation', 'Journeys', 'Campaigns'],
    fields: [
      { key: 'apiKey', label: 'API key', secret: true, placeholder: 'zaptick_live_…', help: 'Zaptick → Developer → API keys' },
      { key: 'webhookSecret', label: 'Webhook signing secret', secret: true, optional: true, help: 'Optional. Lets button replies (Confirm / Cancel) flow back here.' },
    ],
    inbound: true,
    docs: 'https://zaptick.io/api-docs',
  },
  {
    id: 'gokwik', how: 'A private webhook URL', name: 'GoKwik', category: 'Checkout', color: '#1E2A78', tier: 'recommended', nextReason: 'On Kwik Checkout? Recover the carts shoppers drop there.',
    summary: 'Receive GoKwik abandoned carts with their RTO risk flag, and attribute GoKwik orders automatically.',
    unlocks: ['Recovery for carts dropped in Kwik Checkout', 'GoKwik’s RTO risk flag in COD scoring', 'Tracked recovery links'],
    fields: [{ key: 'merchantId', label: 'GoKwik merchant ID', optional: true, help: 'For your reference only. Used to label events.' }],
    inbound: true,
  },
  {
    id: 'meta', how: 'Access token', name: 'Meta Ads', category: 'Ads', color: '#0866FF', tier: 'recommended', nextReason: 'See real ROAS against Shopify revenue, and catch tired creatives.',
    summary: 'Campaign spend, ROAS and creative fatigue from your ad account, next to real Shopify revenue.',
    unlocks: ['Spend and ROAS by campaign and ad', 'Blended ROAS against Shopify revenue', 'Creative fatigue alerts'],
    fields: [
      { key: 'accessToken', label: 'Access token', secret: true, help: 'A system-user token with ads_read. Business settings → System users.' },
      { key: 'adAccountId', label: 'Ad account ID', placeholder: 'act_1234567890' },
    ],
  },
  {
    id: 'anthropic', how: 'API key', name: 'Claude', category: 'AI', color: '#D97757', tier: 'recommended', nextReason: 'Turns on the agent and ad copy in Studio.',
    summary: 'Powers the agent and writes ad and WhatsApp copy in Studio.',
    unlocks: ['Ask the agent anything', 'Ad and WhatsApp copy in Studio', 'English, Hinglish and Hindi'],
    fields: [{ key: 'apiKey', label: 'Anthropic API key', secret: true, placeholder: 'sk-ant-…', help: 'Leave empty to use the platform key, if your plan includes it.' }],
  },
  {
    id: 'higgsfield', how: 'API key', name: 'Higgsfield', category: 'AI', color: '#111111', tier: 'optional', nextReason: 'Generate product images and short videos for ads.',
    summary: 'Generates product images and short UGC-style videos for ads.',
    unlocks: ['Product images in Studio', 'Short UGC-style videos'],
    fields: [
      { key: 'apiKey', label: 'API key', secret: true },
      { key: 'apiSecret', label: 'API secret', secret: true, optional: true },
    ],
  },
  {
    id: 'shiprocket', how: 'A private webhook URL', name: 'Shiprocket', category: 'Logistics', color: '#7B3FE4', tier: 'optional', nextReason: 'Exact delivered and RTO status for every order.',
    summary: 'Courier status webhooks mark delivered and RTO orders precisely, instead of guessing from tags.',
    unlocks: ['Exact delivered and RTO status', 'Pincode RTO rates', 'Better COD risk scores'],
    fields: [],
    inbound: true,
  },
];

export const INTEGRATION_BY_ID = Object.fromEntries(INTEGRATIONS.map((i) => [i.id, i])) as Record<IntegrationId, IntegrationInfo>;
