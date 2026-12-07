import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import MessageLog, { type IMessageLog } from '@/models/MessageLog';
import { getSettings } from '@/lib/settings';
import { sendTemplate, zaptickKey } from '@/lib/integrations/zaptick';

export interface SendRequest {
  workspaceId: string;
  phone?: string;
  template: string;
  language?: string;
  variables?: string[];
  buttonUrlSuffix?: string;
  customerKey?: string;
  source: IMessageLog['source'];
  /**
   * transactional = order/COD/recovery messages the shopper expects; these
   * ignore quiet hours and the weekly cap. marketing = everything else.
   */
  kind: 'transactional' | 'marketing';
  idempotencyKey?: string;
}

export type SendOutcome =
  | { status: 'sent'; messageId?: string; logId: string }
  | { status: 'skipped'; reason: string; logId?: string; retryAt?: Date }
  | { status: 'failed'; error: string; logId: string };

/** Hour of day in a timezone, 0-23. */
export function localHour(d: Date, timeZone: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone }).format(d)) % 24;
}

export function inQuietHours(hour: number, q: { start: number; end: number }): boolean {
  if (q.start === q.end) return false;
  return q.start < q.end ? hour >= q.start && hour < q.end : hour >= q.start || hour < q.end;
}

/** Next moment outside quiet hours, checked in 15-minute steps. */
export function nextSendableAt(from: Date, timeZone: string, q: { start: number; end: number }): Date {
  let t = new Date(from);
  for (let i = 0; i < 24 * 4 && inQuietHours(localHour(t, timeZone), q); i++) t = new Date(t.getTime() + 15 * 60_000);
  return t;
}

/**
 * The single way anything in the product sends a WhatsApp message. Applies
 * the workspace's quiet hours and frequency cap to marketing sends, logs
 * every attempt, and never throws: callers branch on the outcome.
 */
export async function sendWhatsApp(req: SendRequest): Promise<SendOutcome> {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(req.workspaceId);
  if (!req.phone) return { status: 'skipped', reason: 'No phone number' };

  const settings = await getSettings(req.workspaceId);
  if (req.kind === 'marketing') {
    const now = new Date();
    if (inQuietHours(localHour(now, settings.timezone), settings.quietHours)) {
      return { status: 'skipped', reason: 'Quiet hours', retryAt: nextSendableAt(now, settings.timezone, settings.quietHours) };
    }
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
    const recent = await MessageLog.countDocuments({ workspaceId: ws, to: req.phone, status: { $in: ['sent', 'delivered', 'read', 'replied'] }, sentAt: { $gte: weekAgo }, 'source.kind': { $in: ['campaign', 'automation'] } });
    if (recent >= settings.frequencyCap) {
      const log = await MessageLog.create({ workspaceId: ws, channel: 'whatsapp', to: req.phone, template: req.template, status: 'skipped', error: 'Weekly frequency cap reached', source: req.source, customerKey: req.customerKey, kind: req.kind });
      return { status: 'skipped', reason: 'Frequency cap', logId: String(log._id) };
    }
  }

  const apiKey = await zaptickKey(req.workspaceId);
  const log = await MessageLog.create({ workspaceId: ws, channel: 'whatsapp', to: req.phone, template: req.template, status: 'queued', source: req.source, customerKey: req.customerKey, kind: req.kind });
  if (!apiKey) {
    log.status = 'failed';
    log.error = 'Zaptick is not connected';
    await log.save();
    return { status: 'failed', error: log.error, logId: String(log._id) };
  }
  try {
    const { messageId } = await sendTemplate(apiKey, {
      phone: req.phone,
      templateName: req.template,
      language: req.language,
      variables: req.variables,
      buttonUrlSuffix: req.buttonUrlSuffix,
      idempotencyKey: req.idempotencyKey ?? String(log._id),
      metadata: { source: req.source.kind, logId: String(log._id) },
    });
    log.status = 'sent';
    log.providerMessageId = messageId;
    await log.save();
    return { status: 'sent', messageId, logId: String(log._id) };
  } catch (err) {
    log.status = 'failed';
    log.error = err instanceof Error ? err.message : String(err);
    await log.save();
    return { status: 'failed', error: log.error, logId: String(log._id) };
  }
}
