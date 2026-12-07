/**
 * Journey vocabulary and the preset library, as plain data. Client-safe:
 * the builder and the gallery render it, presets.ts installs it.
 */
import type { Step, TriggerType } from '@/models/Automation';

export const TRIGGER_INFO: Record<TriggerType, { label: string; sentence: string; subject: 'cart' | 'order' | 'customer' }> = {
  checkout_abandoned: { label: 'Cart abandoned', sentence: 'a shopper leaves checkout without paying', subject: 'cart' },
  order_placed: { label: 'Order placed', sentence: 'any order is placed', subject: 'order' },
  cod_order_placed: { label: 'COD order placed', sentence: 'a cash-on-delivery order is placed', subject: 'order' },
  order_fulfilled: { label: 'Order shipped', sentence: 'an order is fulfilled in Shopify', subject: 'order' },
  first_order: { label: 'First order', sentence: 'a customer places their first order', subject: 'order' },
  tier_entered: { label: 'Customer group changes', sentence: 'a customer moves into a group', subject: 'customer' },
  days_since_order: { label: 'Days after an order', sentence: 'a set number of days pass after an order', subject: 'order' },
};

export const TRIGGER_ORDER: TriggerType[] = ['checkout_abandoned', 'cod_order_placed', 'order_placed', 'first_order', 'order_fulfilled', 'days_since_order', 'tier_entered'];

export const STEP_INFO: Record<Step['kind'], { label: string; help: string }> = {
  wait: { label: 'Wait', help: 'Pause before the next step.' },
  message: { label: 'WhatsApp message', help: 'Send an approved Zaptick template.' },
  condition: { label: 'Check', help: 'Carry on only if something is true.' },
  tag_order: { label: 'Tag order', help: 'Add a tag to the order in Shopify.' },
  exit: { label: 'Exit', help: 'End the journey here.' },
};

export type PresetKey = 'cart_recovery' | 'cod_confirmation' | 'review_request' | 'second_order' | 'winback' | 'replenishment' | 'welcome';

export interface PresetMeta {
  key: PresetKey;
  title: string;
  description: string;
  why: string;
  /** Which WhatsApp template category to pick in Zaptick. */
  templateCategory: 'MARKETING' | 'UTILITY';
  /** What the merchant's template should say and which buttons it needs. */
  templateHint: string;
  area: 'Convert' | 'Engage' | 'Retain';
}

export interface PresetDef {
  name: string;
  description: string;
  trigger: { type: TriggerType; config?: Record<string, unknown> };
  steps: Step[];
  exitOnOrder: boolean;
  holdout: number;
}

const H = 60;
const D = 24 * H;

export const PRESETS: PresetMeta[] = [
  {
    key: 'cart_recovery', area: 'Convert',
    title: 'Abandoned cart recovery',
    description: 'Three WhatsApp nudges at 30 minutes, 1 day and 3 days. The last one carries a single-use discount.',
    why: 'Most carts that come back do so within an hour; the discount is saved for the shoppers who needed it, so you don’t train everyone to wait for a code.',
    templateCategory: 'MARKETING',
    templateHint: 'Body with the name, cart value and items; a dynamic URL button set to <your Kartos URL>/r/{{1}}. One template recovers carts from Shopify and GoKwik, and every tap is tracked.',
  },
  {
    key: 'cod_confirmation', area: 'Convert',
    title: 'COD order confirmation',
    description: 'An instant WhatsApp asking the shopper to confirm or cancel their cash-on-delivery order.',
    why: 'Unconfirmed COD orders are where RTO lives. A one-tap confirmation catches fake and impulse orders before you pay to ship them.',
    templateCategory: 'UTILITY',
    templateHint: 'Utility template with the order number and total, and two quick-reply buttons: “Confirm order” (payload cod_confirm) and “Cancel order” (payload cod_cancel).',
  },
  {
    key: 'review_request', area: 'Retain',
    title: 'Review request',
    description: '8 days after a shipped order, ask how it went and link to the review page.',
    why: 'Ask after the parcel has had time to arrive and be used, never before. Reviews from verified buyers lift conversion on the product page.',
    templateCategory: 'MARKETING',
    templateHint: 'Short ask with the name and items; a URL button to your review page.',
  },
  {
    key: 'second_order', area: 'Retain',
    title: 'Second order nudge',
    description: 'On day 21 after a first order with no repeat, send a single-use offer; remind once 4 days later.',
    why: 'The jump from one order to two is the biggest drop in D2C retention. A timed offer to first-time buyers converts far better than a blanket sale.',
    templateCategory: 'MARKETING',
    templateHint: 'Offer with the name and the discount code; a URL button to your store.',
  },
  {
    key: 'winback', area: 'Retain',
    title: 'Win back at-risk customers',
    description: 'When a regular customer goes quiet (moves to At risk), send a capped offer and one reminder.',
    why: 'At-risk customers already know you. Reaching them before they lapse costs a fraction of acquiring someone new.',
    templateCategory: 'MARKETING',
    templateHint: '“We miss you” with the name and a discount code; a URL button to your store.',
  },
  {
    key: 'replenishment', area: 'Retain',
    title: 'Replenishment reminder',
    description: '30 days after an order with no reorder, remind the shopper to restock what they bought.',
    why: 'Consumables run out on a schedule. A reminder at the right moment turns a one-off buyer into a routine one.',
    templateCategory: 'MARKETING',
    templateHint: 'Reminder with the name and the items; a URL button to reorder.',
  },
  {
    key: 'welcome', area: 'Engage',
    title: 'Welcome after first order',
    description: 'Ten minutes after a first order, thank the shopper and tell them what to expect.',
    why: 'The first message sets the tone and saves your number in their WhatsApp, so later messages are recognised and read.',
    templateCategory: 'MARKETING',
    templateHint: 'Thank-you with the name and store name.',
  },
];

export const PRESET_BY_KEY = Object.fromEntries(PRESETS.map((p) => [p.key, p])) as Record<PresetKey, PresetMeta>;

const msg = (id: string, params: string[], extra: Partial<Extract<Step, { kind: 'message' }>> = {}): Step =>
  ({ id, kind: 'message', channel: 'whatsapp', template: '', language: 'en', params, ...extra });

/** Step definitions. Templates are blank: the merchant picks their own approved one. */
export function presetDefinition(key: PresetKey, opts: { firstNudgeMinutes?: number } = {}): PresetDef {
  const first = Math.min(Math.max(opts.firstNudgeMinutes ?? 30, 15), 6 * H);
  switch (key) {
    case 'cart_recovery':
      return {
        name: 'Abandoned cart recovery', description: PRESET_BY_KEY[key].description,
        trigger: { type: 'checkout_abandoned', config: {} },
        steps: [
          { id: 'wait-1', kind: 'wait', minutes: first },
          msg('msg-1', ['{{first_name}}', '{{items}}'], { buttonUrl: '{{recovery_code}}' }),
          { id: 'wait-2', kind: 'wait', minutes: Math.max(D - first, H) },
          msg('msg-2', ['{{first_name}}', '{{cart_value}}'], { buttonUrl: '{{recovery_code}}' }),
          { id: 'wait-3', kind: 'wait', minutes: 2 * D },
          msg('msg-3', ['{{first_name}}', '{{discount_code}}'], { buttonUrl: '{{recovery_code}}', discountCode: 'auto:10' }),
        ],
        exitOnOrder: true, holdout: 0.05,
      };
    case 'cod_confirmation':
      return {
        name: 'COD order confirmation', description: PRESET_BY_KEY[key].description,
        trigger: { type: 'cod_order_placed', config: {} },
        steps: [msg('msg-1', ['{{first_name}}', '{{order_name}}', '{{order_total}}'])],
        exitOnOrder: false, holdout: 0,
      };
    case 'review_request':
      return {
        name: 'Review request', description: PRESET_BY_KEY[key].description,
        trigger: { type: 'days_since_order', config: { days: 8, requireFulfilled: true } },
        steps: [msg('msg-1', ['{{first_name}}', '{{items}}'])],
        exitOnOrder: false, holdout: 0,
      };
    case 'second_order':
      return {
        name: 'Second order nudge', description: PRESET_BY_KEY[key].description,
        trigger: { type: 'days_since_order', config: { days: 21, firstOrderOnly: true, onlyIfNoReorder: true } },
        steps: [
          msg('msg-1', ['{{first_name}}', '{{discount_code}}'], { discountCode: 'auto:10' }),
          { id: 'wait-1', kind: 'wait', minutes: 4 * D },
          msg('msg-2', ['{{first_name}}', '{{discount_code}}']),
        ],
        exitOnOrder: true, holdout: 0.05,
      };
    case 'winback':
      return {
        name: 'Win back at-risk customers', description: PRESET_BY_KEY[key].description,
        trigger: { type: 'tier_entered', config: { tier: 'at_risk' } },
        steps: [
          msg('msg-1', ['{{first_name}}', '{{discount_code}}'], { discountCode: 'auto:15' }),
          { id: 'wait-1', kind: 'wait', minutes: 3 * D },
          msg('msg-2', ['{{first_name}}', '{{discount_code}}']),
        ],
        exitOnOrder: true, holdout: 0.05,
      };
    case 'replenishment':
      return {
        name: 'Replenishment reminder', description: PRESET_BY_KEY[key].description,
        trigger: { type: 'days_since_order', config: { days: 30, onlyIfNoReorder: true } },
        steps: [
          msg('msg-1', ['{{first_name}}', '{{items}}']),
          { id: 'wait-1', kind: 'wait', minutes: 3 * D },
          msg('msg-2', ['{{first_name}}', '{{items}}']),
        ],
        exitOnOrder: true, holdout: 0.05,
      };
    case 'welcome':
      return {
        name: 'Welcome after first order', description: PRESET_BY_KEY[key].description,
        trigger: { type: 'first_order', config: {} },
        steps: [{ id: 'wait-1', kind: 'wait', minutes: 10 }, msg('msg-1', ['{{first_name}}', '{{store_name}}'])],
        exitOnOrder: false, holdout: 0,
      };
  }
}

/** "Starts when a shopper leaves checkout…" for lists. */
export function describeTrigger(t: { type: TriggerType; config?: Record<string, unknown> }, tierLabel?: (id: string) => string): string {
  const c = t.config ?? {};
  if (t.type === 'tier_entered') return c.tier ? `Customer moves into ${tierLabel ? tierLabel(String(c.tier)) : String(c.tier)}` : 'Customer moves into a group';
  if (t.type === 'days_since_order') {
    const bits = [`${Number(c.days) || '?'} days after ${c.firstOrderOnly ? 'a first order' : 'an order'}`];
    if (c.requireFulfilled) bits.push('if shipped');
    if (c.onlyIfNoReorder) bits.push('if no reorder');
    return bits.join(', ');
  }
  const min = Number(c.minValue);
  const base = TRIGGER_INFO[t.type].label;
  return Number.isFinite(min) && min > 0 ? `${base} (₹${min.toLocaleString('en-IN')}+)` : base;
}
