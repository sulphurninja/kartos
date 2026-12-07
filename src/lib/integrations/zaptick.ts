import 'server-only';
import { createHmac, timingSafeEqual } from 'crypto';
import { getCredentials } from './store';

/**
 * Zaptick public API client. Auth is `X-API-Key: zaptick_live_…`; the WABA
 * is resolved from the key. Endpoints (see Zaptick api-docs):
 *   POST /api/send            template message
 *   GET  /api/templates       approved templates
 *   POST /api/contacts        upsert contact
 *   POST /api/workflows/trigger  start a Zaptick workflow by trigger key
 * Outbound webhooks are signed: X-Zaptick-Signature = hex HMAC-SHA256(body).
 */
const BASE = () => (process.env.ZAPTICK_BASE_URL || 'https://zaptick.io').replace(/\/$/, '');

export class ZaptickError extends Error {
  constructor(message: string, readonly status?: number, readonly code?: string) { super(message); }
}

export interface ZaptickTemplate { id: string; name: string; category: string; language: string; status: string; content?: string; variables?: number; type?: string }

async function call<T>(apiKey: string, path: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<T> {
  const res = await fetch(`${BASE()}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
      ...(init.idempotencyKey ? { 'Idempotency-Key': init.idempotencyKey } : {}),
      ...(init.headers ?? {}),
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || body.success === false) {
    const msg = String(body.message ?? body.error ?? `Zaptick returned ${res.status}`);
    throw new ZaptickError(msg, res.status, typeof body.code === 'string' ? body.code : undefined);
  }
  return body as T;
}

export async function zaptickKey(workspaceId: string): Promise<string | null> {
  const creds = await getCredentials(workspaceId, 'zaptick');
  return creds?.secrets.apiKey || null;
}

export async function listTemplates(apiKey: string): Promise<ZaptickTemplate[]> {
  const body = await call<{ templates?: ZaptickTemplate[] }>(apiKey, '/api/templates?status=approved');
  return (body.templates ?? []).filter((t) => String(t.status).toLowerCase() === 'approved');
}

/** Cheap call that proves the key works. */
export async function testKey(apiKey: string): Promise<{ templates: number }> {
  const t = await listTemplates(apiKey);
  return { templates: t.length };
}

export interface SendTemplateInput {
  phone: string;
  templateName: string;
  language?: string;
  /** Positional values for {{1}}, {{2}}… */
  variables?: string[];
  /** For URL buttons with a dynamic suffix. */
  buttonUrlSuffix?: string;
  idempotencyKey?: string;
  metadata?: Record<string, unknown>;
}

export async function sendTemplate(apiKey: string, input: SendTemplateInput): Promise<{ messageId?: string }> {
  const variables: Record<string, string> = {};
  (input.variables ?? []).forEach((v, i) => { variables[String(i + 1)] = v; });
  if (input.buttonUrlSuffix) variables.btn_url_0 = input.buttonUrlSuffix;
  const body = await call<{ data?: { whatsappMessageId?: string; requestId?: string } }>(apiKey, '/api/send', {
    method: 'POST',
    idempotencyKey: input.idempotencyKey,
    body: JSON.stringify({
      phone: input.phone,
      templateName: input.templateName,
      language: input.language ?? 'en',
      variables,
      idempotencyKey: input.idempotencyKey,
      metadata: input.metadata,
      // Synchronous send, so we get the WhatsApp message id that status webhooks reference.
      async: false,
    }),
  });
  return { messageId: body.data?.whatsappMessageId ?? body.data?.requestId };
}

export async function upsertContact(apiKey: string, c: { phone?: string; email?: string; name?: string; tags?: string[]; customFields?: Record<string, unknown> }) {
  return call<{ contact?: { id: string } }>(apiKey, '/api/contacts', { method: 'POST', body: JSON.stringify({ ...c, upsert: true }) });
}

export async function triggerWorkflow(apiKey: string, triggerKey: string, phone: string, data?: Record<string, unknown>) {
  return call<{ data?: { executionId: string } }>(apiKey, '/api/workflows/trigger', { method: 'POST', body: JSON.stringify({ triggerKey, phone, data }) });
}

export function verifyZaptickSignature(raw: string, signature: string | null, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature.replace(/^sha256=/, ''));
  return a.length === b.length && timingSafeEqual(a, b);
}
