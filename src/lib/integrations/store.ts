import 'server-only';
import { randomBytes } from 'crypto';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import Integration, { type IIntegration, type Provider } from '@/models/Integration';

/**
 * Read and write integrations. Secrets never leave this module except to
 * the provider clients that need them; pages get `IntegrationStatus` only.
 */
export interface IntegrationStatus {
  provider: Provider;
  connected: boolean;
  status: IIntegration['status'] | 'not_connected';
  config: Record<string, unknown>;
  /** Which secret fields are set, never their values. */
  secretsSet: string[];
  inboundUrl?: string;
  connectedAt?: Date;
  lastEventAt?: Date;
  lastError?: string;
  eventsReceived: number;
  lastDelivery?: { at: Date; saved: number; skipped: string[]; payload: unknown };
}

const ws = (id: string) => new mongoose.Types.ObjectId(id);

export async function getIntegration(workspaceId: string, provider: Provider) {
  await dbConnect();
  return Integration.findOne({ workspaceId: ws(workspaceId), provider }).lean();
}

export function readSecrets(row: Pick<IIntegration, 'secretsEnc'> | null | undefined): Record<string, string> {
  if (!row?.secretsEnc) return {};
  try { return JSON.parse(decryptSecret(row.secretsEnc)); } catch { return {}; }
}

/** Secrets for a connected provider, or null when it is not connected. */
export async function getCredentials(workspaceId: string, provider: Provider): Promise<{ secrets: Record<string, string>; config: Record<string, unknown> } | null> {
  const row = await getIntegration(workspaceId, provider);
  if (!row || row.status === 'disconnected') return null;
  return { secrets: readSecrets(row), config: row.config ?? {} };
}

export function inboundUrl(provider: Provider, token?: string): string | undefined {
  if (!token) return undefined;
  const base = (process.env.APP_URL ?? 'http://localhost:3100').replace(/\/$/, '');
  return `${base}/api/hooks/${provider}/${token}`;
}

export async function listStatuses(workspaceId: string): Promise<Record<string, IntegrationStatus>> {
  await dbConnect();
  const rows = await Integration.find({ workspaceId: ws(workspaceId) }).lean();
  return Object.fromEntries(rows.map((r) => [r.provider, toStatus(r)]));
}

export function toStatus(r: Pick<IIntegration, "provider" | "status" | "config" | "secretsEnc" | "inboundToken" | "connectedAt" | "lastEventAt" | "lastError" | "eventsReceived"> & Pick<Partial<IIntegration>, "lastDelivery">): IntegrationStatus {
  return {
    provider: r.provider,
    connected: r.status === 'connected',
    status: r.status,
    config: r.config ?? {},
    secretsSet: Object.entries(readSecrets(r)).filter(([, v]) => v).map(([k]) => k),
    inboundUrl: inboundUrl(r.provider, r.inboundToken),
    connectedAt: r.connectedAt,
    lastEventAt: r.lastEventAt,
    lastError: r.lastError,
    eventsReceived: r.eventsReceived ?? 0,
    lastDelivery: r.lastDelivery,
  };
}

/**
 * Save an integration. Empty secret values keep the stored ones, so a form
 * can be re-submitted without re-typing keys. Creates the inbound token once.
 */
export async function saveIntegration(
  workspaceId: string,
  provider: Provider,
  input: { secrets?: Record<string, string>; config?: Record<string, unknown>; userId?: string; status?: IIntegration['status']; lastError?: string | null },
) {
  await dbConnect();
  const existing = await Integration.findOne({ workspaceId: ws(workspaceId), provider });
  const merged = { ...readSecrets(existing), ...Object.fromEntries(Object.entries(input.secrets ?? {}).filter(([, v]) => v?.trim()).map(([k, v]) => [k, v.trim()])) };
  const doc = existing ?? new Integration({ workspaceId: ws(workspaceId), provider, config: {} });
  doc.secretsEnc = Object.keys(merged).length ? encryptSecret(JSON.stringify(merged)) : undefined;
  doc.config = { ...(doc.config ?? {}), ...(input.config ?? {}) };
  doc.markModified('config');
  doc.status = input.status ?? 'connected';
  if (input.lastError !== undefined) doc.lastError = input.lastError ?? undefined;
  doc.lastCheckedAt = new Date();
  if (!doc.connectedAt || doc.status === 'connected') doc.connectedAt ??= new Date();
  if (input.userId) doc.connectedBy = new mongoose.Types.ObjectId(input.userId);
  doc.inboundToken ??= randomBytes(18).toString('base64url');
  await doc.save();
  return toStatus(doc.toObject() as IIntegration);
}

export async function disconnectIntegration(workspaceId: string, provider: Provider) {
  await dbConnect();
  await Integration.updateOne({ workspaceId: ws(workspaceId), provider }, { $set: { status: 'disconnected' }, $unset: { secretsEnc: 1 } });
}

export async function rotateInboundToken(workspaceId: string, provider: Provider) {
  await dbConnect();
  await Integration.updateOne({ workspaceId: ws(workspaceId), provider }, { $set: { inboundToken: randomBytes(18).toString('base64url') } });
}

/** Resolve a webhook URL token to its integration, and count the event. */
export async function resolveInbound(provider: Provider, token: string) {
  await dbConnect();
  if (!token || token.length < 16) return null;
  return Integration.findOneAndUpdate(
    { provider, inboundToken: token, status: { $ne: 'disconnected' } },
    { $set: { lastEventAt: new Date() }, $inc: { eventsReceived: 1 } },
    { new: true },
  ).lean();
}
