import 'server-only';
import { testKey } from './zaptick';
import type { Provider } from '@/models/Integration';

/**
 * Prove credentials work before we say "Connected". Returns a short summary
 * for the UI, or throws with a message the merchant can act on.
 */
export async function verifyCredentials(provider: Provider, secrets: Record<string, string>, config: Record<string, unknown>): Promise<string> {
  switch (provider) {
    case 'zaptick': {
      if (!secrets.apiKey) throw new Error('Paste your Zaptick API key.');
      const { templates } = await testKey(secrets.apiKey);
      return `${templates} approved WhatsApp template${templates === 1 ? '' : 's'} found`;
    }
    case 'meta': {
      const act = String(config.adAccountId ?? '').trim();
      if (!secrets.accessToken || !act) throw new Error('Both the access token and the ad account ID are needed.');
      const id = act.startsWith('act_') ? act : `act_${act}`;
      const res = await fetch(`https://graph.facebook.com/v21.0/${id}?fields=name,currency,account_status&access_token=${encodeURIComponent(secrets.accessToken)}`, { cache: 'no-store', signal: AbortSignal.timeout(12_000) });
      const body = (await res.json().catch(() => ({}))) as { name?: string; currency?: string; error?: { message?: string } };
      if (!res.ok || body.error) throw new Error(`Meta said: ${body.error?.message ?? res.status}`);
      return `${body.name} (${body.currency})`;
    }
    case 'anthropic': {
      if (!secrets.apiKey) return 'Using the platform key';
      const res = await fetch('https://api.anthropic.com/v1/models?limit=1', { headers: { 'x-api-key': secrets.apiKey, 'anthropic-version': '2023-06-01' }, cache: 'no-store', signal: AbortSignal.timeout(12_000) });
      if (!res.ok) throw new Error(res.status === 401 ? 'That Anthropic key was rejected.' : `Anthropic returned ${res.status}`);
      return 'Key accepted';
    }
    case 'higgsfield':
      if (!secrets.apiKey) throw new Error('Paste your Higgsfield API key.');
      return 'Saved. It is checked on the first generation.';
    case 'gokwik':
    case 'shiprocket':
      return 'Webhook URL ready';
  }
}
