import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import { zaptickKey } from '@/lib/integrations/zaptick';
import { inQuietHours, localHour, nextSendableAt, sendWhatsApp } from '@/lib/messaging/send';
import { normalizePhone, renderParam, renderParams } from '@/lib/messaging/variables';
import { getSettings } from '@/lib/settings';
import Campaign, { type ICampaign } from '@/models/Campaign';
import Customer from '@/models/Customer';
import MessageLog from '@/models/MessageLog';
import Store from '@/models/Store';
import Workspace from '@/models/Workspace';
import { audienceFilter } from './audience';

/**
 * Broadcasts, sent in batches by a one-minute job. A campaign is claimed
 * with a lease; customers are walked in _id order from `cursor`, and the
 * cursor is saved after every small chunk. Before a chunk is sent, any
 * number this campaign already has a MessageLog for is skipped, and every
 * send carries an idempotency key, so a crash or overlapping tick never
 * messages anyone twice.
 */

const BATCH = 100;
const CHUNK = 10;
const LEASE_MS = 3 * 60_000;
const MAX_CAMPAIGNS_PER_TICK = 3;

type CampaignLean = Omit<ICampaign, keyof mongoose.Document> & { _id: mongoose.Types.ObjectId };

export async function sendDueCampaigns(): Promise<string> {
  await dbConnect();
  const out: string[] = [];
  for (let i = 0; i < MAX_CAMPAIGNS_PER_TICK; i++) {
    const now = new Date();
    const c = await Campaign.findOneAndUpdate(
      { status: { $in: ['scheduled', 'sending'] }, scheduledAt: { $lte: now }, $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] },
      { $set: { status: 'sending', lockedUntil: new Date(now.getTime() + LEASE_MS) } },
      { sort: { scheduledAt: 1 }, new: true },
    ).lean<CampaignLean>();
    if (!c) break;
    try {
      out.push(`${c.name}: ${await sendBatch(c)}`);
    } catch (err) {
      console.error('[campaigns] batch failed', String(c._id), err);
      await Campaign.updateOne({ _id: c._id, lockedUntil: c.lockedUntil }, { $set: { lockedUntil: null, lastError: err instanceof Error ? err.message.slice(0, 300) : String(err) } });
      out.push(`${c.name}: error`);
    }
  }
  return out.join(' · ') || 'nothing due';
}

async function sendBatch(c: CampaignLean): Promise<string> {
  const ws = String(c.workspaceId);
  const lease = { _id: c._id, lockedUntil: c.lockedUntil };
  const release = (set: Record<string, unknown>) => Campaign.updateOne(lease, { $set: { ...set, lockedUntil: null } });

  if (!(await zaptickKey(ws))) {
    await release({ status: 'paused', lastError: 'Zaptick is not connected. Reconnect it, then resume.' });
    return 'paused (Zaptick not connected)';
  }
  const filter = await audienceFilter(ws, c.audience);
  if (!filter) {
    await release({ status: 'failed', finishedAt: new Date(), lastError: 'The audience segment no longer exists.' });
    return 'failed (segment deleted)';
  }

  const settings = await getSettings(ws);
  const now = new Date();
  if (inQuietHours(localHour(now, settings.timezone), settings.quietHours)) {
    const at = nextSendableAt(now, settings.timezone, settings.quietHours);
    await release({ scheduledAt: at });
    return `quiet hours, resumes ${at.toISOString()}`;
  }

  if (!c.startedAt) {
    await Campaign.updateOne(lease, { $set: { startedAt: now, 'counts.audience': await Customer.countDocuments(filter), lastError: null } });
  }

  const customers = await Customer.find({ ...filter, ...(c.cursor ? { _id: { $gt: new mongoose.Types.ObjectId(c.cursor) } } : {}) })
    .sort({ _id: 1 }).limit(BATCH).select('_id phone name customerKey shop').lean();

  if (!customers.length) {
    await Campaign.updateOne({ ...lease, status: 'sending' }, { $set: { status: 'sent', finishedAt: new Date(), lockedUntil: null } });
    return 'finished';
  }

  const storeName = (await Store.findOne({ workspaceId: c.workspaceId, uninstalledAt: { $exists: false } }).select('name').lean())?.name
    ?? (await Workspace.findById(c.workspaceId).select('name').lean())?.name;

  // Numbers this campaign has already handled (earlier batch, other store, or a crash mid-chunk).
  const phones = customers.map((x) => normalizePhone(x.phone)).filter((p): p is string => !!p);
  const handled = new Set<string>(await MessageLog.distinct('to', { workspaceId: c.workspaceId, 'source.kind': 'campaign', 'source.id': c._id, to: { $in: phones } }));

  let sent = 0, failed = 0, skipped = 0;
  for (let i = 0; i < customers.length; i += CHUNK) {
    const chunk = customers.slice(i, i + CHUNK);
    const counts = { sent: 0, failed: 0, skipped: 0 };
    const defer: { to?: Date } = {};
    await Promise.all(chunk.map(async (cust) => {
      const phone = normalizePhone(cust.phone);
      if (!phone || handled.has(phone)) return;
      handled.add(phone);
      const ctx = { name: cust.name, storeName, discountCode: c.discountCode };
      const { values } = renderParams(c.params, ctx);
      const button = c.buttonUrl?.trim() ? renderParam(c.buttonUrl, ctx).value : undefined;
      const r = await sendWhatsApp({
        workspaceId: ws, phone, template: c.template, language: c.language, variables: values, buttonUrlSuffix: button || undefined,
        customerKey: cust.customerKey, source: { kind: 'campaign', id: c._id }, kind: 'marketing',
        idempotencyKey: `campaign:${c._id}:${phone}`,
      });
      if (r.status === 'sent') counts.sent++;
      else if (r.status === 'failed') counts.failed++;
      else if (r.retryAt) { defer.to = r.retryAt; handled.delete(phone); }
      else counts.skipped++;
    }));
    sent += counts.sent; failed += counts.failed; skipped += counts.skipped;

    // Quiet hours began mid-batch: keep the cursor before this chunk; anyone sent in it is in MessageLog.
    const deferTo = defer.to;
    const cursor = deferTo ? (i > 0 ? String(customers[i - 1]!._id) : c.cursor) : String(chunk[chunk.length - 1]!._id);
    const res = await Campaign.updateOne(lease, {
      $set: { cursor, ...(deferTo ? { scheduledAt: deferTo, lockedUntil: null } : {}) },
      $inc: { 'counts.sent': counts.sent, 'counts.failed': counts.failed, 'counts.skipped': counts.skipped },
    });
    if (deferTo) return `${sent} sent, paused for quiet hours`;
    if (res.matchedCount !== 1) return `${sent} sent, lease lost`;
    // Merchant paused or cancelled mid-batch.
    const still = await Campaign.findById(c._id).select('status').lean();
    if (still?.status !== 'sending') { await release({}); return `${sent} sent, stopped (${still?.status})`; }
  }

  if (customers.length < BATCH) {
    await Campaign.updateOne({ ...lease, status: 'sending' }, { $set: { status: 'sent', finishedAt: new Date(), lockedUntil: null } });
    return `${sent} sent, finished`;
  }
  await release({});
  return `${sent} sent, ${failed} failed, ${skipped} skipped`;
}
