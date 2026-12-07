import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { useE2eDatabase } from './env';

/**
 * GoKwik cart recovery, end to end, with real code and a real database:
 * GoKwik webhook → Checkout → checkout_abandoned → journey run → WhatsApp
 * send via Zaptick (mocked HTTP) → tracked link tap → order → recovered.
 */
const dbName = useE2eDatabase();

const zaptickCalls: Array<{ url: string; body: any }> = [];
vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  zaptickCalls.push({ url: String(url), body });
  return new Response(JSON.stringify({ success: true, data: { whatsappMessageId: `wamid.E2E${zaptickCalls.length}` } }), { status: 200, headers: { 'content-type': 'application/json' } });
}));

// A GoKwik abandoned-cart payload with the keys, value types and envelope
// of live GoKwik traffic (synthetic values). See parse.test.ts.
const GOKWIK_PAYLOAD = {
  request_id: 'gk-req-e2e-001',
  abc_url: 'https://kartos-e2e-store.myshopify.com?mrid=e2e-cart-token',
  checkout_url: 'https://kartos-e2e-store.myshopify.com/checkout/e2e',
  created_at: new Date(Date.now() - 60_000).toISOString(),
  drop_stage: 'Payment Page',
  drop_off_reasons: null,
  rto_risk_flag: 'Low Risk',
  mkt_source: 'facebook', mkt_medium: 'paid', mkt_campaign: '120251',
  currency: 'INR',
  total_price: '1499.00', items_subtotal_price: '1499.00', total_discount: '0.00', cod_charges: 0,
  item_count: 2,
  items: [
    { name: 'Kumkumadi Face Serum', quantity: 1, price: '999.00', product_id: '111' },
    { name: 'Ubtan Face Wash', quantity: 1, price: '500.00', product_id: '333' },
  ],
  customer: { firstname: 'Priya', lastname: '', phone: '+919876543210', email: 'priya@example.com' },
  address: { line1: '12 Linking Road', city: 'Mumbai', state: 'Maharashtra', pincode: '400050', country: 'India' },
  shipping: { name: 'Free Shipping', title: 'Free Shipping', price: '0.00', method: 'Standard' },
  is_abandoned: true,
  store_platform: 'Shopify',
};

let mongoose: typeof import('mongoose').default;
let ws: string;
const SHOP = 'kartos-e2e-store.myshopify.com';

beforeAll(async () => {
  expect(dbName).toMatch(/^kartos_e2e_[0-9a-f]{8}$/);
  const { dbConnect } = await import('@/lib/db');
  mongoose = await dbConnect();
  expect(mongoose.connection.db!.databaseName).toBe(dbName);

  const Workspace = (await import('@/models/Workspace')).default;
  const Store = (await import('@/models/Store')).default;
  const Automation = (await import('@/models/Automation')).default;
  const { saveIntegration } = await import('@/lib/integrations/store');

  const w = await Workspace.create({ name: 'E2E Brand' });
  ws = String(w._id);
  await Store.create({ workspaceId: w._id, shop: SHOP, name: 'E2E Store', accessTokenEnc: 'unused', pixelToken: 'e2e-pixel', installedAt: new Date() });
  // Quiet hours off so the send is provable at any time of day (they're covered by unit tests).
  const { updateSettings } = await import('@/lib/settings');
  await updateSettings(ws, 'quietHours', { start: 0, end: 0 });
  await saveIntegration(ws, 'gokwik', { config: {} });
  await saveIntegration(ws, 'zaptick', { secrets: { apiKey: 'zaptick_live_e2e' } });
  await Automation.create({
    workspaceId: w._id, name: 'Cart recovery (e2e)', preset: 'cart_recovery', status: 'active',
    trigger: { type: 'checkout_abandoned', config: {} },
    steps: [
      { id: 'wait-1', kind: 'wait', minutes: 30 },
      { id: 'msg-1', kind: 'message', channel: 'whatsapp', template: 'cart_reminder', language: 'en', params: ['{{first_name}}', '{{items}}'], buttonUrl: '{{recovery_code}}' },
    ],
    exitOnOrder: true, holdout: 0,
  });
});

afterAll(async () => {
  if (mongoose?.connection.db && mongoose.connection.db.databaseName === dbName && dbName.startsWith('kartos_e2e_')) {
    await mongoose.connection.db.dropDatabase();
  }
  await mongoose?.disconnect();
});

describe('GoKwik abandoned cart → WhatsApp recovery → recovered order', () => {
  let checkoutId: string;

  it('accepts the webhook on the workspace’s secret URL and stores the cart', async () => {
    const { resolveInbound } = await import('@/lib/integrations/store');
    const Integration = (await import('@/models/Integration')).default;
    const gk = await Integration.findOne({ provider: 'gokwik' }).lean();
    expect(gk?.inboundToken).toBeTruthy();
    expect(await resolveInbound('gokwik', 'wrong-token-wrong-token')).toBeNull();

    const integration = await resolveInbound('gokwik', gk!.inboundToken!);
    const { handleGokwikWebhook } = await import('@/lib/checkout/gokwik');
    await handleGokwikWebhook(integration!, GOKWIK_PAYLOAD);
    // Same cart again (GoKwik retries): must not duplicate.
    await handleGokwikWebhook(integration!, GOKWIK_PAYLOAD);

    const Checkout = (await import('@/models/Checkout')).default;
    const carts = await Checkout.find({ source: 'gokwik' }).lean();
    expect(carts).toHaveLength(1);
    const c = carts[0]!;
    checkoutId = String(c._id);
    expect(c.status).toBe('abandoned');
    expect(c.phone).toMatch(/9876543210$/);
    expect(c.name).toBe('Priya');
    expect(c.total).toBe(1499);
    expect(c.items).toHaveLength(2);
    expect(c.recoveryUrl).toBe(GOKWIK_PAYLOAD.abc_url);
    expect(c.shop).toBe(SHOP);
    expect(c.abandonEventAt).toBeTruthy();
    expect(c.providerRisk).toBe('low');
    expect(c.address?.pincode).toBe('400050');

    // The delivery is recorded for the GoKwik dialog.
    const after = await Integration.findOne({ provider: 'gokwik' }).lean();
    expect(after?.lastDelivery).toMatchObject({ saved: 1, skipped: [], payload: { request_id: 'gk-req-e2e-001' } });
  });

  it('records a payload it cannot read instead of dropping it silently', async () => {
    const Integration = (await import('@/models/Integration')).default;
    const gk = await Integration.findOne({ provider: 'gokwik' }).lean();
    const { handleGokwikWebhook } = await import('@/lib/checkout/gokwik');
    await handleGokwikWebhook(gk!, { test: true, request_id: 'ping' });
    const after = await Integration.findOne({ provider: 'gokwik' }).lean();
    expect(after?.lastDelivery).toMatchObject({ saved: 0, skipped: ['No phone, email or recovery link on the cart'] });
    // Nothing was saved from it.
    expect((await (await import('@/models/Checkout')).default.countDocuments({ source: 'gokwik' }))).toBe(1);
  });

  it('enters the cart into the recovery journey once', async () => {
    const AutomationRun = (await import('@/models/AutomationRun')).default;
    const runs = await AutomationRun.find({}).lean();
    expect(runs).toHaveLength(1);
    expect(String(runs[0]!.subject.checkoutId)).toBe(checkoutId);
  });

  it('sends the WhatsApp template through Zaptick when the wait is over', async () => {
    const AutomationRun = (await import('@/models/AutomationRun')).default;
    const { advanceRuns } = await import('@/lib/automation/engine');
    const run = (await AutomationRun.findOne({}).lean())!;
    // Time travel: the 30-minute wait is over (and stay inside sending hours).
    for (let i = 0; i < 4 && zaptickCalls.length === 0; i++) {
      await AutomationRun.updateOne({ _id: run._id }, { $set: { nextAt: new Date(Date.now() - 1000) }, $unset: { lockedUntil: 1 } });
      await advanceRuns([String(run._id)]);
    }
    const after = (await AutomationRun.findOne({ _id: run._id }).lean())!;
    const sends = zaptickCalls.filter((c) => c.url.endsWith('/api/send'));
    expect(sends, JSON.stringify(after.log)).toHaveLength(1);
    const b = sends[0]!.body;
    expect(b.templateName).toBe('cart_reminder');
    expect(b.phone).toMatch(/9876543210$/);
    expect(b.variables['1']).toBe('Priya');
    expect(b.variables['2']).toContain('Kumkumadi Face Serum');
    expect(b.variables.btn_url_0).toBe(checkoutId);
    expect(b.async).toBe(false);

    const MessageLog = (await import('@/models/MessageLog')).default;
    const log = await MessageLog.findOne({}).lean();
    expect(log?.status).toBe('sent');
  });

  it('the tracked link redirects to GoKwik’s cart and counts the tap', async () => {
    const { NextRequest } = await import('next/server');
    const { GET } = await import('@/app/r/[id]/route');
    const res = await GET(new NextRequest(`http://localhost:3100/r/${checkoutId}`), { params: Promise.resolve({ id: checkoutId }) });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(new URL(GOKWIK_PAYLOAD.abc_url).href);
    const Checkout = (await import('@/models/Checkout')).default;
    const c = (await Checkout.findById(checkoutId).lean())!;
    expect(c.clicks).toBe(1);
    expect(c.recovery.some((r) => r.status === 'clicked')).toBe(true);
  });

  it('an order from the same shopper marks the cart recovered, with revenue credited', async () => {
    const { closeCheckoutForOrder } = await import('@/lib/checkout/ingest');
    await closeCheckoutForOrder(ws, SHOP, { orderId: '9000000001', phone: '+919876543210', email: 'priya@example.com', total: 1499, placedAt: new Date() });
    const Checkout = (await import('@/models/Checkout')).default;
    const c = (await Checkout.findById(checkoutId).lean())!;
    expect(c.status).toBe('recovered');
    expect(c.recoveredValue).toBe(1499);
  });
});
