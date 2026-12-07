import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import { emit } from '@/lib/events';
import { verifyZaptickSignature } from '@/lib/integrations/zaptick';
import { readSecrets } from '@/lib/integrations/store';
import Automation from '@/models/Automation';
import MessageLog, { type IMessageLog } from '@/models/MessageLog';
import type { IIntegration } from '@/models/Integration';
import { mapCodReply } from './replies';
import { STATUS_RANK, parseZaptickWebhook, type ParsedWebhook } from './webhook';
import { normalizePhone, phoneVariants } from './variables';

/**
 * Zaptick's outbound webhook: delivery status updates move MessageLog
 * forward; replies mark the message answered and, for COD confirmations,
 * become cod_reply events. Signed with X-Zaptick-Signature when the
 * integration has a webhook secret.
 */

export async function handleZaptickWebhook(
  integration: Pick<IIntegration, 'workspaceId' | 'secretsEnc' | 'config'>,
  raw: string,
  body: unknown,
  headers: Record<string, string>,
): Promise<void> {
  const secret = readSecrets(integration).webhookSecret;
  if (secret) {
    const sig = headers['x-zaptick-signature'] ?? headers['X-Zaptick-Signature'] ?? null;
    if (!verifyZaptickSignature(raw, sig, secret)) {
      console.warn('[zaptick] webhook signature mismatch; ignored', String(integration.workspaceId));
      return;
    }
  }
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(String(integration.workspaceId));
  const p = parseZaptickWebhook(body);

  if (p.kind === 'status' && p.status) {
    await applyStatus(ws, p);
    return;
  }
  if (p.kind === 'reply') await applyReply(ws, p);
}

async function findLog(ws: mongoose.Types.ObjectId, p: ParsedWebhook) {
  if (p.logId && mongoose.Types.ObjectId.isValid(p.logId)) {
    const byId = await MessageLog.findOne({ _id: new mongoose.Types.ObjectId(p.logId), workspaceId: ws });
    if (byId) return byId;
  }
  const ids = [...p.messageIds, ...(p.contextId ? [p.contextId] : [])];
  if (!ids.length) return null;
  return MessageLog.findOne({ workspaceId: ws, providerMessageId: { $in: ids } });
}

async function applyStatus(ws: mongoose.Types.ObjectId, p: ParsedWebhook) {
  const log = await findLog(ws, p);
  if (!log) return;
  const status = p.status!;
  const set: Partial<IMessageLog> = {};
  if (status === 'failed') {
    // A late failure never overwrites a confirmed delivery or read.
    if ((STATUS_RANK[log.status] ?? 0) >= STATUS_RANK.delivered!) return;
    set.status = 'failed';
    set.failedAt = p.at;
    set.error = p.error ?? log.error ?? 'Failed at WhatsApp';
  } else {
    if (status === 'delivered') set.deliveredAt = log.deliveredAt ?? p.at;
    if (status === 'read') { set.readAt = log.readAt ?? p.at; set.deliveredAt = log.deliveredAt ?? p.at; }
    // Status only moves forward; a delivery after a read (webhooks arrive out of order) keeps "read".
    if (log.status === 'failed' || (STATUS_RANK[status] ?? 0) > (STATUS_RANK[log.status] ?? -1)) set.status = status;
    if (log.status === 'failed' && status !== 'sent') set.error = undefined;
  }
  if (!log.providerMessageId && p.messageIds[0]) set.providerMessageId = p.messageIds[0];
  await MessageLog.updateOne({ _id: log._id }, { $set: set });
}

async function applyReply(ws: mongoose.Types.ObjectId, p: ParsedWebhook) {
  const phone = normalizePhone(p.phone);
  const replyText = (p.text ?? p.payload ?? '').slice(0, 300);
  const since = new Date(Date.now() - 3 * 86_400_000);

  // The message being answered: the referenced one, else our latest to this number.
  let log = p.contextId ? await MessageLog.findOne({ workspaceId: ws, providerMessageId: p.contextId }) : null;
  if (!log && phone) {
    log = await MessageLog.findOne({ workspaceId: ws, to: { $in: phoneVariants(phone) }, status: { $in: ['sent', 'delivered', 'read', 'replied'] }, sentAt: { $gte: since } }).sort({ sentAt: -1 });
  }
  if (log) {
    const isButton = !!p.payload || /button/.test(p.event);
    await MessageLog.updateOne({ _id: log._id }, {
      $set: {
        status: 'replied', repliedAt: log.repliedAt ?? new Date(), reply: replyText || log.reply,
        readAt: log.readAt ?? new Date(), deliveredAt: log.deliveredAt ?? new Date(),
        ...(isButton && !log.clickedAt ? { clickedAt: new Date() } : {}),
      },
    });
  }

  const answer = mapCodReply({ payload: p.payload, text: p.text });
  if (!answer || !phone) return;
  // Free text ("yes", "ok") only counts if we recently asked this number to confirm a COD order.
  if (!answer.fromPayload) {
    const codJourneys = await Automation.find({ workspaceId: ws, 'trigger.type': 'cod_order_placed' }).select('_id').lean();
    const asked = codJourneys.length && await MessageLog.exists({
      workspaceId: ws, to: { $in: phoneVariants(phone) }, 'source.kind': 'automation',
      'source.id': { $in: codJourneys.map((j) => j._id) }, sentAt: { $gte: since },
    });
    if (!asked) return;
  }
  await emit({ type: 'cod_reply', workspaceId: String(ws), orderId: answer.orderId, phone, answer: answer.answer });
}
