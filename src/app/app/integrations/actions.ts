'use server';

import { revalidatePath } from 'next/cache';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import { INTEGRATION_BY_ID } from '@/lib/integrations/catalog';
import { disconnectIntegration, getIntegration, readSecrets, rotateInboundToken, saveIntegration } from '@/lib/integrations/store';
import { verifyCredentials } from '@/lib/integrations/verify';
import { audit } from '@/lib/audit';
import { PROVIDERS, type Provider } from '@/models/Integration';

const asProvider = (p: string): Provider => {
  if (!(PROVIDERS as readonly string[]).includes(p)) throw new Error('Unknown integration');
  return p as Provider;
};

/** Save credentials, verify them against the provider, and record the outcome. */
export async function connectIntegration(provider: string, fd: FormData): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const p = asProvider(provider);
    const info = INTEGRATION_BY_ID[p];
    const secrets: Record<string, string> = {};
    const config: Record<string, unknown> = {};
    for (const f of info.fields) {
      const v = String(fd.get(f.key) ?? '').trim();
      if (f.secret) secrets[f.key] = v;
      else config[f.key] = v;
    }
    // Verify with the merged secrets (blank fields keep the stored values).
    const existing = await getIntegration(ctx.workspaceId, p);
    const merged = { ...readSecrets(existing), ...Object.fromEntries(Object.entries(secrets).filter(([, v]) => v)) };
    for (const f of info.fields) {
      if (!f.optional && !(f.secret ? merged[f.key] : config[f.key])) return { ok: false, error: `${f.label} is required.` };
    }
    let summary: string;
    try {
      summary = await verifyCredentials(p, merged, config);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not verify those details.' };
    }
    await saveIntegration(ctx.workspaceId, p, { secrets, config: { ...config, summary }, userId: ctx.userId, status: 'connected', lastError: null });
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'integration.connected', info.name, summary);
    revalidatePath('/app', 'layout');
    return { ok: true, message: `${info.name} connected · ${summary}` };
  });
}

export async function disconnect(provider: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const p = asProvider(provider);
    await disconnectIntegration(ctx.workspaceId, p);
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'integration.disconnected', INTEGRATION_BY_ID[p].name);
    revalidatePath('/app', 'layout');
    return { ok: true, message: `${INTEGRATION_BY_ID[p].name} disconnected` };
  });
}

export async function rotateUrl(provider: string): Promise<ActionResult> {
  return action(async () => {
    const ctx = await requireWorkspace('admin');
    const p = asProvider(provider);
    await rotateInboundToken(ctx.workspaceId, p);
    await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'integration.url_rotated', INTEGRATION_BY_ID[p].name);
    return { ok: true, message: 'New webhook URL generated. Update it in the sender’s dashboard.' };
  });
}
