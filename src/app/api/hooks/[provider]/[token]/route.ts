import { after, NextRequest, NextResponse } from 'next/server';
import { PROVIDERS, type Provider } from '@/models/Integration';
import { resolveInbound } from '@/lib/integrations/store';
import { handleGokwikWebhook } from '@/lib/checkout/gokwik';
import { handleZaptickWebhook } from '@/lib/messaging/inbound';
import { handleShiprocketWebhook } from '@/lib/cod/shiprocket';

export const dynamic = 'force-dynamic';

/**
 * Inbound webhooks from third parties, one URL per workspace and provider:
 *   /api/hooks/gokwik/<token>      abandoned carts (GoKwik does not sign; the token is the secret)
 *   /api/hooks/zaptick/<token>     message status + button replies (also HMAC-signed)
 *   /api/hooks/shiprocket/<token>  courier status (delivered, RTO)
 * We answer fast and process after the response, like the Shopify webhooks.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ provider: string; token: string }> }) {
  const { provider, token } = await params;
  if (!(PROVIDERS as readonly string[]).includes(provider)) return NextResponse.json({ error: 'unknown provider' }, { status: 404 });
  const integration = await resolveInbound(provider as Provider, token);
  if (!integration) return NextResponse.json({ error: 'unknown endpoint' }, { status: 404 });

  const raw = await req.text();
  if (raw.length > 2_000_000) return NextResponse.json({ error: 'payload too large' }, { status: 413 });
  let body: unknown;
  try { body = raw ? JSON.parse(raw) : {}; } catch {
    // Some senders post form-encoded bodies.
    body = Object.fromEntries(new URLSearchParams(raw));
  }
  const headers = Object.fromEntries(req.headers.entries());

  after(async () => {
    try {
      if (provider === 'gokwik') await handleGokwikWebhook(integration, body);
      else if (provider === 'zaptick') await handleZaptickWebhook(integration, raw, body, headers);
      else if (provider === 'shiprocket') await handleShiprocketWebhook(integration, body);
    } catch (err) {
      console.error(`[hooks] ${provider} failed`, err);
    }
  });
  return NextResponse.json({ ok: true });
}

/** Some dashboards ping the URL with GET when you save it. */
export async function GET() {
  return NextResponse.json({ ok: true });
}
