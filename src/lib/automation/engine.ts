import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import type { CommerceEvent } from '@/lib/events';
import { sendWhatsApp } from '@/lib/messaging/send';
import { normalizePhone, phoneVariants, renderParam, renderParams, tokensIn, type MessageContext } from '@/lib/messaging/variables';
import { getSettings } from '@/lib/settings';
import { adminGraphQL, assertNoUserErrors } from '@/lib/shopify/admin';
import Automation, { type IAutomation, type MessageStep, type StepStat } from '@/models/Automation';
import AutomationRun, { type IAutomationRun, type RunSubject } from '@/models/AutomationRun';
import Checkout from '@/models/Checkout';
import Customer from '@/models/Customer';
import MessageLog from '@/models/MessageLog';
import Order from '@/models/Order';
import Store from '@/models/Store';
import Workspace from '@/models/Workspace';
import Campaign from '@/models/Campaign';
import { attributeUntil, autoDiscountPct, isHeldOut, messageKind, planStep, triggerConfigMatches, triggersFor, type Facts } from './logic';

/**
 * The journey engine. Events enter shoppers into active automations
 * (one run per automation per cart/order, enforced by a unique index); a
 * one-minute job claims due runs with a lease (lockedUntil) and walks their
 * steps until the next wait. Every write after the claim is conditional on
 * still holding the lease, so a run converted mid-flight is never revived
 * and two ticks never process the same run.
 */

const MIN = 60_000;
const DAY = 1440 * MIN;
const LEASE_MS = 2 * MIN;
const MAX_RUNS_PER_TICK = 200;
const MAX_STEPS_PER_CLAIM = 12;
const TICK_BUDGET_MS = 45_000;
const SENT_STATUSES = ['sent', 'delivered', 'read', 'replied'];

type Lean<T> = Omit<T, keyof mongoose.Document> & { _id: mongoose.Types.ObjectId };
type AutomationLean = Lean<IAutomation>;
type RunLean = Lean<IAutomationRun>;

const oid = (id: string | mongoose.Types.ObjectId) => (typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id);
const validOid = (id?: string) => !!id && mongoose.Types.ObjectId.isValid(id) && String(new mongoose.Types.ObjectId(id)) === id;

/* ── Entering ─────────────────────────────────────────────────── */

/**
 * Create a run in one automation for one subject. Returns the run id, or
 * null when this subject already has a run (dedupe) or can't be messaged.
 */
export async function enterRun(a: AutomationLean, dedupeKey: string, subject: RunSubject, now = new Date()): Promise<string | null> {
  if (!subject.phone) return null;
  const automationId = String(a._id);
  const subjectKey = subject.customerKey || subject.phone || dedupeKey;
  // Control groups only make sense where conversions are measured.
  const held = a.exitOnOrder && isHeldOut(a.holdout, automationId, subjectKey);
  try {
    const run = await AutomationRun.create({
      workspaceId: a.workspaceId,
      automationId: a._id,
      dedupeKey,
      subject,
      status: held ? 'holdout' : 'waiting',
      holdout: held,
      stepIndex: 0,
      nextAt: now,
      enteredAt: now,
      attributeUntil: attributeUntil(now, a.steps),
      log: [{ at: now, event: held ? 'held_out' : 'entered', detail: held ? 'In the control group: no messages, conversions still counted' : undefined }],
    });
    await Automation.updateOne({ _id: a._id }, { $inc: { 'stats.entered': 1, ...(held ? { 'stats.heldOut': 1 } : {}) } });
    return held ? null : String(run._id);
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return null;
    throw err;
  }
}

async function phoneFor(ws: mongoose.Types.ObjectId, customerKey?: string): Promise<{ phone?: string; name?: string }> {
  if (!customerKey) return {};
  const c = await Customer.findOne({ workspaceId: ws, customerKey, phone: { $nin: [null, ''] } }).select('phone name').lean();
  return { phone: c?.phone, name: c?.name };
}

/** Subject and dedupe key for an event, enriched from the checkout/order rows. */
async function subjectFor(e: CommerceEvent): Promise<{ dedupeKey: string; subject: RunSubject; value?: number; tier?: string } | null> {
  const ws = oid(e.workspaceId);
  switch (e.type) {
    case 'checkout_abandoned': {
      const checkout = validOid(e.checkoutId)
        ? await Checkout.findOne({ _id: oid(e.checkoutId), workspaceId: ws }).select('token shop name phone recoveryUrl total providerRisk').lean()
        : null;
      const subject: RunSubject = {
        customerKey: e.customerKey, email: e.email,
        phone: normalizePhone(e.phone ?? checkout?.phone),
        name: e.name ?? checkout?.name,
        checkoutId: checkout?._id as mongoose.Types.ObjectId | undefined,
        checkoutToken: checkout?.token,
        shop: checkout?.shop,
        value: e.value ?? checkout?.total,
        recoveryUrl: e.recoveryUrl ?? checkout?.recoveryUrl,
        risk: e.risk ?? checkout?.providerRisk,
      };
      if (!subject.phone) Object.assign(subject, await fillFromCustomer(ws, subject));
      return { dedupeKey: `checkout:${e.checkoutId}`, subject, value: subject.value };
    }
    case 'order_placed':
    case 'order_fulfilled': {
      const order = await Order.findOne({ workspaceId: ws, orderId: e.orderId }).select('shop paymentMethod risk total').lean();
      const subject: RunSubject = {
        customerKey: e.customerKey, phone: normalizePhone(e.phone), name: e.name,
        email: e.type === 'order_placed' ? e.email : undefined,
        orderId: e.orderId, value: e.value ?? order?.total, shop: order?.shop,
        orderName: e.type === 'order_placed' ? e.orderName : undefined,
        checkoutToken: e.type === 'order_placed' ? e.checkoutToken : undefined,
        isCod: e.type === 'order_placed' ? e.isCod : order?.paymentMethod === 'cod',
        risk: order?.risk?.band,
      };
      if (!subject.phone) Object.assign(subject, await fillFromCustomer(ws, subject));
      return { dedupeKey: `order:${e.orderId}`, subject, value: subject.value };
    }
    case 'tier_entered': {
      const subject: RunSubject = { customerKey: e.customerKey, phone: normalizePhone(e.phone), name: e.name, tier: e.tier };
      if (!subject.phone) Object.assign(subject, await fillFromCustomer(ws, subject));
      // Re-entering the same group in a later month is a new trip.
      const month = new Date().toISOString().slice(0, 7);
      return { dedupeKey: `tier:${e.tier}:${e.customerKey}:${month}`, subject, tier: e.tier };
    }
    default:
      return null;
  }
}

async function fillFromCustomer(ws: mongoose.Types.ObjectId, s: RunSubject): Promise<Partial<RunSubject>> {
  const c = await phoneFor(ws, s.customerKey);
  return { phone: normalizePhone(c.phone), name: s.name ?? c.name };
}

/**
 * Enter an event into every active automation whose trigger matches.
 * Idempotent: repeating the event finds the existing runs. Returns the ids
 * of new (non-holdout) runs so the caller can advance them right away.
 */
export async function enterAutomations(e: CommerceEvent): Promise<string[]> {
  await dbConnect();
  const types = triggersFor(e);
  if (!types.length) return [];
  const automations = await Automation.find({ workspaceId: oid(e.workspaceId), status: 'active', 'trigger.type': { $in: types } }).lean<AutomationLean[]>();
  if (!automations.length) return [];
  const s = await subjectFor(e);
  if (!s) return [];
  const created: string[] = [];
  for (const a of automations) {
    if (!triggerConfigMatches(a.trigger, { tier: s.tier, value: s.value })) continue;
    const id = await enterRun(a, s.dedupeKey, s.subject);
    if (id) created.push(id);
  }
  return created;
}

/* ── Scheduled triggers ───────────────────────────────────────── */

/**
 * Hourly: enter orders placed N days ago into days_since_order journeys.
 * The window looks back three hours so a missed tick is caught up; the
 * dedupe key makes the overlap harmless.
 */
export async function enqueueScheduledTriggers(): Promise<string> {
  await dbConnect();
  const now = Date.now();
  const automations = await Automation.find({ status: 'active', 'trigger.type': 'days_since_order' }).lean<AutomationLean[]>();
  let entered = 0;
  for (const a of automations) {
    const c = a.trigger.config ?? {};
    const days = Number(c.days);
    if (!(days > 0)) continue;
    const end = new Date(now - days * DAY);
    const start = new Date(end.getTime() - 3 * 60 * MIN);
    const orders = await Order.find({
      workspaceId: a.workspaceId,
      placedAt: { $gte: start, $lt: end },
      cancelledAt: null,
      customerKey: { $nin: [null, ''] },
      ...(c.requireFulfilled ? { fulfillmentStatus: 'fulfilled', rto: { $ne: true } } : {}),
    }).select('orderId customerKey shop total paymentMethod placedAt').limit(500).lean();
    if (!orders.length) continue;

    const customers = await Customer.find({ workspaceId: a.workspaceId, customerKey: { $in: orders.map((o) => o.customerKey!) } }).select('customerKey phone name').lean();
    const byKey = new Map(customers.map((x) => [x.customerKey, x]));
    for (const o of orders) {
      const cust = byKey.get(o.customerKey!);
      const phone = normalizePhone(cust?.phone);
      if (!phone) continue;
      const others = { workspaceId: a.workspaceId, customerKey: o.customerKey, orderId: { $ne: o.orderId }, cancelledAt: null };
      if (c.firstOrderOnly && (await Order.exists({ ...others, placedAt: { $lt: o.placedAt } }))) continue;
      if (c.onlyIfNoReorder && (await Order.exists({ ...others, placedAt: { $gt: o.placedAt } }))) continue;
      const id = await enterRun(a, `order:${o.orderId}`, {
        customerKey: o.customerKey, phone, name: cust?.name, orderId: o.orderId, shop: o.shop, value: o.total, isCod: o.paymentMethod === 'cod',
      });
      if (id) entered++;
    }
  }
  return `${entered} entered`;
}

/* ── Advancing ────────────────────────────────────────────────── */

interface TickCache {
  automations: Map<string, AutomationLean | null>;
  settings: Map<string, Awaited<ReturnType<typeof getSettings>>>;
  storeNames: Map<string, string | undefined>;
}
const newCache = (): TickCache => ({ automations: new Map(), settings: new Map(), storeNames: new Map() });

async function cachedAutomation(c: TickCache, id: string) {
  if (!c.automations.has(id)) c.automations.set(id, await Automation.findById(id).lean<AutomationLean>());
  return c.automations.get(id)!;
}
async function cachedSettings(c: TickCache, ws: string) {
  if (!c.settings.has(ws)) c.settings.set(ws, await getSettings(ws));
  return c.settings.get(ws)!;
}

async function claimOne(extra: Record<string, unknown> = {}): Promise<RunLean | null> {
  const now = new Date();
  return AutomationRun.findOneAndUpdate(
    { ...extra, status: { $in: ['waiting', 'running'] }, nextAt: { $lte: now }, $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] },
    { $set: { lockedUntil: new Date(now.getTime() + LEASE_MS), status: 'running' } },
    { sort: { nextAt: 1 }, new: true },
  ).lean<RunLean>();
}

/** Every minute: claim due runs and walk them to their next wait. */
export async function advanceDueRuns(): Promise<string> {
  await dbConnect();
  const started = Date.now();
  const cache = newCache();
  let n = 0;
  while (n < MAX_RUNS_PER_TICK && Date.now() - started < TICK_BUDGET_MS) {
    const run = await claimOne();
    if (!run) break;
    n++;
    await processSafely(run, cache);
  }
  return `${n} runs`;
}

/** Advance specific runs now (e.g. an instant COD confirmation right after entry). */
export async function advanceRuns(ids: string[]): Promise<void> {
  if (!ids.length) return;
  await dbConnect();
  const cache = newCache();
  for (const id of ids.slice(0, 20)) {
    const run = await claimOne({ _id: oid(id) });
    if (run) await processSafely(run, cache);
  }
}

async function processSafely(run: RunLean, cache: TickCache) {
  try {
    await processRun(run, cache);
  } catch (err) {
    console.error('[automation] run failed', String(run._id), err);
    await AutomationRun.updateOne(
      { _id: run._id, lockedUntil: run.lockedUntil },
      {
        $set: { status: 'waiting', nextAt: new Date(Date.now() + 5 * MIN), lockedUntil: null },
        $push: { log: { $each: [{ at: new Date(), event: 'error', detail: err instanceof Error ? err.message.slice(0, 300) : String(err) }], $slice: -100 } },
      },
    );
  }
}

type LogEntry = { at: Date; stepId?: string; event: string; detail?: string };

/**
 * Persist a step's outcome only if we still hold the lease. Returns false
 * when the run was taken from us (converted, exited, or re-claimed).
 */
async function persist(run: RunLean, set: Record<string, unknown>, log: LogEntry[]): Promise<boolean> {
  const res = await AutomationRun.updateOne(
    { _id: run._id, status: 'running', lockedUntil: run.lockedUntil },
    { $set: set, ...(log.length ? { $push: { log: { $each: log, $slice: -100 } } } : {}) },
  );
  return res.modifiedCount === 1;
}

async function bumpStep(automationId: mongoose.Types.ObjectId, stepId: string, inc: Partial<StepStat>, stats: Record<string, number> = {}) {
  const $inc: Record<string, number> = { [`stepStats.${stepId}.reached`]: 1 };
  for (const [k, v] of Object.entries(inc)) $inc[`stepStats.${stepId}.${k}`] = v!;
  for (const [k, v] of Object.entries(stats)) $inc[`stats.${k}`] = v;
  await Automation.updateOne({ _id: automationId }, { $inc });
}

async function processRun(run: RunLean, cache: TickCache): Promise<void> {
  const a = await cachedAutomation(cache, String(run.automationId));
  const now = () => new Date();
  if (!a) {
    await persist(run, { status: 'exited', exitReason: 'Journey deleted', lockedUntil: null }, [{ at: now(), event: 'exited', detail: 'Journey deleted' }]);
    return;
  }
  if (a.status !== 'active') {
    // Paused journeys freeze their runs in place; they resume when switched back on.
    await persist(run, { status: 'waiting', nextAt: new Date(Date.now() + 15 * MIN), lockedUntil: null }, []);
    return;
  }

  let index = run.stepIndex;
  let subject = { ...run.subject };
  let facts: Facts | null = null;
  let ctx: MessageContext | null = null;

  for (let i = 0; i < MAX_STEPS_PER_CLAIM; i++) {
    const needsFacts = a.steps[index]?.kind === 'condition';
    if (needsFacts && !facts) facts = await computeFacts(run, subject);
    const plan = planStep(a.steps, index, facts ?? { hasOrderedSinceEntry: false });
    const step = a.steps[index];

    switch (plan.type) {
      case 'complete':
        if (await persist(run, { status: 'completed', lockedUntil: null }, [{ at: now(), event: 'completed' }])) {
          await Automation.updateOne({ _id: a._id }, { $inc: { 'stats.completed': 1 } });
        }
        return;

      case 'exit':
        if (await persist(run, { status: 'exited', exitReason: plan.reason, lockedUntil: null }, [{ at: now(), stepId: step?.id, event: 'exited', detail: plan.reason }])) {
          if (step) await bumpStep(a._id, step.id, {});
        }
        return;

      case 'wait': {
        if (plan.minutes <= 0) { index = plan.next; continue; }
        const until = new Date(Date.now() + plan.minutes * MIN);
        if (await persist(run, { status: 'waiting', stepIndex: plan.next, nextAt: until, lockedUntil: null }, [{ at: now(), stepId: step!.id, event: 'waiting', detail: `Until ${until.toISOString()}` }])) {
          await bumpStep(a._id, step!.id, {});
        }
        return;
      }

      case 'goto': {
        if (!(await persist(run, { stepIndex: plan.next }, [{ at: now(), stepId: step!.id, event: 'checked', detail: plan.detail }]))) return;
        await bumpStep(a._id, step!.id, {});
        index = plan.next;
        continue;
      }

      case 'tag': {
        const detail = await tagOrder(run, subject, plan.tag);
        if (!(await persist(run, { stepIndex: plan.next }, [{ at: now(), stepId: step!.id, event: detail.ok ? 'tagged' : 'tag_failed', detail: detail.message }]))) return;
        await bumpStep(a._id, step!.id, detail.ok ? {} : { failed: 1 });
        index = plan.next;
        continue;
      }

      case 'send': {
        ctx ??= await buildContext(String(run.workspaceId), { subject, cache });
        const settings = await cachedSettings(cache, String(run.workspaceId));
        const out = await sendStep(run, a, plan.step, subject, ctx, settings.recovery.maxDiscountPct);
        if (out.subjectPatch) {
          subject = { ...subject, ...out.subjectPatch };
          ctx = { ...ctx, discountCode: subject.discountCode };
        }
        const subjectSet = out.subjectPatch ? Object.fromEntries(Object.entries(out.subjectPatch).map(([k, v]) => [`subject.${k}`, v])) : {};
        if (out.deferUntil) {
          await persist(run, { ...subjectSet, status: 'waiting', nextAt: out.deferUntil, lockedUntil: null }, out.log);
          return;
        }
        if (!(await persist(run, { ...subjectSet, stepIndex: plan.next }, out.log))) return;
        await bumpStep(a._id, plan.step.id, out.stepInc, out.statsInc);
        index = plan.next;
        continue;
      }
    }
  }
  // Long chains of instant steps: release and pick up again next tick.
  await persist(run, { status: 'waiting', nextAt: new Date(), lockedUntil: null }, []);
}

/* ── Steps ────────────────────────────────────────────────────── */

interface SendResult {
  log: LogEntry[];
  deferUntil?: Date;
  subjectPatch?: Partial<RunSubject>;
  stepInc: Partial<StepStat>;
  statsInc: Record<string, number>;
}

async function sendStep(run: RunLean, a: AutomationLean, step: MessageStep, subject: RunSubject, ctx: MessageContext, maxDiscountPct: number): Promise<SendResult> {
  const at = new Date();
  const ws = String(run.workspaceId);
  const skip = (detail: string): SendResult => ({ log: [{ at, stepId: step.id, event: 'skipped', detail }], stepInc: { skipped: 1 }, statsInc: { skipped: 1 } });

  // A crash after sending but before saving must not send twice.
  const already = await MessageLog.exists({ 'source.runId': run._id, 'source.stepId': step.id, status: { $in: SENT_STATUSES } });
  if (already) return { log: [{ at, stepId: step.id, event: 'sent', detail: 'Already sent (recovered after restart)' }], stepInc: {}, statsInc: {} };

  if (!step.template) return skip('No template chosen');
  if (!subject.phone) return skip('No phone number');

  let patch: Partial<RunSubject> | undefined;
  let code = subject.discountCode;
  const pct = autoDiscountPct(step.discountCode, maxDiscountPct);
  if (pct !== null && !code) {
    if (pct > 0) {
      try {
        const { createShopifyDiscount } = await import('@/lib/offers/shopify');
        const fresh = `${a.preset === 'winback' ? 'BACK' : a.preset === 'second_order' ? 'AGAIN' : 'SAVE'}${pct}-${String(run._id).slice(-6).toUpperCase()}`;
        const res = await createShopifyDiscount(ws, {
          title: `${a.name}: ${pct}% for ${subject.name ?? subject.phone}`,
          code: fresh, kind: 'percent', value: pct, usageLimit: 1, oncePerCustomer: true,
          startsAt: at, endsAt: new Date(at.getTime() + 7 * DAY),
          purpose: a.trigger.type === 'checkout_abandoned' ? 'recovery' : a.trigger.type === 'tier_entered' ? 'winback' : 'general',
        });
        code = res.code || fresh;
        patch = { discountCode: code };
      } catch (err) {
        console.warn('[automation] discount creation failed', err);
      }
    }
  } else if (step.discountCode && pct === null && !code) {
    code = step.discountCode.trim();
  }
  const msgCtx = { ...ctx, discountCode: code };
  const usesCode = (step.params ?? []).some((p) => tokensIn(p).includes('discount_code')) || tokensIn(step.buttonUrl ?? '').includes('discount_code');
  if (usesCode && !code) {
    const r = skip(pct === 0 ? 'Discounts are capped at 0% in Settings' : 'Could not create the discount code in Shopify');
    return { ...r, subjectPatch: patch };
  }

  const { values } = renderParams(step.params, msgCtx);
  const button = step.buttonUrl?.trim() ? renderParam(step.buttonUrl, msgCtx).value : undefined;
  if (step.buttonUrl?.trim() && !button) return { ...skip('No link for the button (missing cart or order link)'), subjectPatch: patch };

  const outcome = await sendWhatsApp({
    workspaceId: ws,
    phone: subject.phone,
    template: step.template,
    language: step.language,
    variables: values,
    buttonUrlSuffix: button,
    customerKey: subject.customerKey,
    source: { kind: 'automation', id: a._id, runId: run._id, stepId: step.id },
    kind: messageKind(a.trigger.type),
    idempotencyKey: `run:${run._id}:${step.id}`,
  });

  if (outcome.status === 'sent') {
    if (a.trigger.type === 'cod_order_placed' && subject.orderId) {
      try {
        const { markCodPending } = await import('@/lib/cod/confirm');
        await markCodPending(ws, subject.orderId);
      } catch (err) {
        console.warn('[automation] markCodPending failed', err);
      }
    }
    return { log: [{ at, stepId: step.id, event: 'sent', detail: step.template }], subjectPatch: patch, stepInc: { sent: 1 }, statsInc: { messagesSent: 1 } };
  }
  if (outcome.status === 'skipped' && outcome.retryAt) {
    const already = run.log?.some((l) => l.stepId === step.id && l.event === 'deferred');
    return { log: already ? [] : [{ at, stepId: step.id, event: 'deferred', detail: `${outcome.reason}; retry at ${outcome.retryAt.toISOString()}` }], deferUntil: outcome.retryAt, subjectPatch: patch, stepInc: {}, statsInc: {} };
  }
  if (outcome.status === 'skipped') return { ...skip(outcome.reason), subjectPatch: patch };
  return { log: [{ at, stepId: step.id, event: 'failed', detail: outcome.error }], subjectPatch: patch, stepInc: { failed: 1 }, statsInc: { failed: 1 } };
}

async function tagOrder(run: RunLean, subject: RunSubject, tag: string): Promise<{ ok: boolean; message: string }> {
  let orderId = subject.orderId;
  if (!orderId && subject.checkoutId) {
    const c = await Checkout.findOne({ _id: subject.checkoutId, workspaceId: run.workspaceId }).select('orderId').lean();
    orderId = c?.orderId;
  }
  if (!orderId) return { ok: false, message: 'No order to tag' };
  const order = await Order.findOne({ workspaceId: run.workspaceId, orderId }).select('shop source').lean();
  if (!order) return { ok: false, message: 'Order not found' };
  if (order.source !== 'shopify') return { ok: false, message: 'Order is not a Shopify order' };
  try {
    const data = await adminGraphQL<{ tagsAdd: { userErrors: Array<{ message: string }> } }>(
      order.shop,
      'mutation TagOrder($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { userErrors { message } } }',
      { id: `gid://shopify/Order/${orderId}`, tags: [tag] },
    );
    assertNoUserErrors(data.tagsAdd, 'Tag order');
    await Order.updateOne({ workspaceId: run.workspaceId, orderId }, { $addToSet: { tags: tag } });
    return { ok: true, message: tag };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message.slice(0, 200) : 'Shopify error' };
  }
}

async function computeFacts(run: RunLean, subject: RunSubject): Promise<Facts> {
  const or: Record<string, unknown>[] = [];
  if (subject.customerKey) or.push({ customerKey: subject.customerKey });
  if (subject.checkoutToken) or.push({ checkoutToken: subject.checkoutToken });
  const ordered = run.converted?.orderId
    ? true
    : or.length
      ? !!(await Order.exists({ workspaceId: run.workspaceId, placedAt: { $gte: run.enteredAt }, orderId: { $ne: subject.orderId ?? '' }, cancelledAt: null, $or: or }))
      : false;
  let isCod = subject.isCod;
  let risk = subject.risk;
  if ((isCod == null || !risk) && subject.orderId) {
    const o = await Order.findOne({ workspaceId: run.workspaceId, orderId: subject.orderId }).select('paymentMethod risk').lean();
    isCod ??= o?.paymentMethod === 'cod';
    risk ??= o?.risk?.band;
  }
  if ((isCod == null || !risk) && subject.checkoutId) {
    const c = await Checkout.findOne({ _id: subject.checkoutId, workspaceId: run.workspaceId }).select('paymentMethod providerRisk').lean();
    isCod ??= c?.paymentMethod === 'cod';
    risk ??= c?.providerRisk;
  }
  return { hasOrderedSinceEntry: ordered, isCod, cartValue: subject.value, risk };
}

/* ── Message context ──────────────────────────────────────────── */

async function storeName(workspaceId: string, shop: string | undefined, cache?: TickCache): Promise<string | undefined> {
  const key = `${workspaceId}:${shop ?? ''}`;
  if (cache?.storeNames.has(key)) return cache.storeNames.get(key);
  const ws = oid(workspaceId);
  const store = await Store.findOne({ workspaceId: ws, ...(shop ? { shop } : {}), uninstalledAt: { $exists: false } }).select('name shop').lean();
  const name = store?.name ?? (await Workspace.findById(ws).select('name').lean())?.name;
  cache?.storeNames.set(key, name);
  return name;
}

/**
 * Everything a template variable can read, from the run's subject and the
 * live checkout/order rows. Also used by "Send test" with a real sample.
 */
export async function buildContext(workspaceId: string, input: { subject: RunSubject; cache?: TickCache }): Promise<MessageContext> {
  const ws = oid(workspaceId);
  const s = input.subject;
  const ctx: MessageContext = {
    name: s.name, cartValue: s.value, orderTotal: s.value, orderName: s.orderName, orderId: s.orderId,
    cartUrl: s.recoveryUrl, discountCode: s.discountCode,
  };
  if (s.checkoutId) {
    ctx.checkoutId = String(s.checkoutId);
    ctx.linkBase = process.env.APP_URL;
    const c = await Checkout.findOne({ _id: s.checkoutId, workspaceId: ws }).select('items total name recoveryUrl shop').lean();
    if (c) {
      ctx.items = c.items?.map((i) => (i.qty > 1 ? `${i.title} ×${i.qty}` : i.title));
      ctx.cartValue = c.total || ctx.cartValue;
      ctx.name ??= c.name;
      ctx.cartUrl ??= c.recoveryUrl;
      s.shop ??= c.shop;
    }
  }
  if (s.orderId) {
    const o = await Order.findOne({ workspaceId: ws, orderId: s.orderId }).select('lineItems total shop').lean();
    if (o) {
      ctx.items ??= o.lineItems?.map((i) => (i.qty > 1 ? `${i.title} ×${i.qty}` : i.title));
      ctx.orderTotal = o.total || ctx.orderTotal;
      s.shop ??= o.shop;
    }
  }
  if (!ctx.name && s.customerKey) ctx.name = (await phoneFor(ws, s.customerKey)).name;
  ctx.storeName = await storeName(workspaceId, s.shop, input.cache);
  if (s.shop && s.orderId) ctx.orderStatusUrl = `https://${s.shop}/account`;
  return ctx;
}

/**
 * A real recent subject for previews and test sends: the latest abandoned
 * cart for cart journeys, else the latest order. Null when there's none.
 */
export async function sampleSubject(workspaceId: string, kind: 'cart' | 'order' | 'customer'): Promise<{ subject: RunSubject; label: string } | null> {
  await dbConnect();
  const ws = oid(workspaceId);
  if (kind === 'cart') {
    const c = await Checkout.findOne({ workspaceId: ws, status: { $in: ['abandoned', 'recovered', 'completed', 'open'] } }).sort({ updatedAt: -1 })
      .select('token shop name phone total recoveryUrl customerKey').lean();
    if (c) return { subject: { checkoutId: c._id as mongoose.Types.ObjectId, checkoutToken: c.token, shop: c.shop, name: c.name, phone: normalizePhone(c.phone), value: c.total, recoveryUrl: c.recoveryUrl, customerKey: c.customerKey }, label: `cart of ${c.name ?? 'a shopper'}` };
  }
  const o = await Order.findOne({ workspaceId: ws, cancelledAt: null }).sort({ placedAt: -1 }).select('orderId shop total customerKey paymentMethod').lean();
  if (!o) return null;
  const cust = await phoneFor(ws, o.customerKey);
  return { subject: { orderId: o.orderId, shop: o.shop, value: o.total, customerKey: o.customerKey, name: cust.name, phone: normalizePhone(cust.phone), isCod: o.paymentMethod === 'cod' }, label: `order ${o.orderId}` };
}

/* ── Conversions ──────────────────────────────────────────────── */

type OrderEvent = Extract<CommerceEvent, { type: 'order_placed' }>;

/**
 * Credit an order to the journeys and campaign that drove it. Runs in
 * journeys that stop on order are converted (and stopped); control-group
 * runs count separately so lift is measurable. Idempotent per order.
 */
export async function creditOrder(e: OrderEvent): Promise<{ runs: number; campaign: boolean }> {
  await dbConnect();
  const ws = oid(e.workspaceId);
  const now = new Date();
  const phones = phoneVariants(e.phone);
  const or: Record<string, unknown>[] = [];
  if (e.customerKey) or.push({ 'subject.customerKey': e.customerKey });
  if (phones.length) or.push({ 'subject.phone': { $in: phones } });
  if (e.checkoutToken) or.push({ 'subject.checkoutToken': e.checkoutToken });

  let runs = 0;
  if (or.length) {
    const candidates = await AutomationRun.find({
      workspaceId: ws,
      $or: or,
      'converted.orderId': { $exists: false },
      'subject.orderId': { $ne: e.orderId },
      status: { $in: ['waiting', 'running', 'completed', 'holdout'] },
      attributeUntil: { $gte: now },
      enteredAt: { $lte: now },
    }).select('automationId status holdout').limit(50).lean();
    if (candidates.length) {
      const autos = await Automation.find({ _id: { $in: candidates.map((r) => r.automationId) }, exitOnOrder: true }).select('_id').lean();
      const stopOnOrder = new Set(autos.map((x) => String(x._id)));
      for (const r of candidates) {
        if (!stopOnOrder.has(String(r.automationId))) continue;
        const active = r.status === 'waiting' || r.status === 'running';
        const res = await AutomationRun.updateOne(
          { _id: r._id, 'converted.orderId': { $exists: false } },
          {
            $set: { converted: { orderId: e.orderId, value: e.value, at: now }, ...(active ? { status: 'exited', exitReason: 'Ordered', lockedUntil: null } : {}) },
            $push: { log: { at: now, event: 'converted', detail: `${e.orderName ?? e.orderId} · ₹${Math.round(e.value).toLocaleString('en-IN')}` } },
          },
        );
        if (res.modifiedCount !== 1) continue;
        runs++;
        await Automation.updateOne({ _id: r.automationId }, {
          $inc: r.holdout ? { 'stats.heldOutConverted': 1, 'stats.heldOutRevenue': e.value } : { 'stats.converted': 1, 'stats.revenue': e.value },
        });
      }
    }
  }

  // Campaigns: last campaign message to this shopper in the past 7 days gets the order.
  let campaign = false;
  if ((phones.length || e.customerKey) && !(await MessageLog.exists({ workspaceId: ws, attributedOrderId: e.orderId }))) {
    const who: Record<string, unknown>[] = [];
    if (phones.length) who.push({ to: { $in: phones } });
    if (e.customerKey) who.push({ customerKey: e.customerKey });
    const log = await MessageLog.findOne({
      workspaceId: ws, 'source.kind': 'campaign', status: { $in: SENT_STATUSES },
      sentAt: { $gte: new Date(now.getTime() - 7 * DAY), $lte: now }, $or: who,
    }).sort({ sentAt: -1 }).select('source').lean();
    if (log?.source?.id) {
      const res = await MessageLog.updateOne({ _id: log._id, attributedOrderId: { $exists: false } }, { $set: { attributedOrderId: e.orderId, attributedRevenue: e.value } });
      if (res.modifiedCount === 1) {
        await Campaign.updateOne({ _id: log.source.id, workspaceId: ws }, { $inc: { 'counts.converted': 1, 'counts.revenue': e.value } });
        campaign = true;
      }
    }
  }
  return { runs, campaign };
}
