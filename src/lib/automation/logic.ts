/**
 * The pure half of the journey engine: trigger matching, holdout hashing,
 * the step state machine and activation checks. No database, no I/O, so it
 * is unit-tested and safe to import from the builder UI.
 */
import type { ConditionStep, MessageStep, Step, TriggerType } from '@/models/Automation';

/* ── Triggers ─────────────────────────────────────────────────── */

export type EventLike =
  | { type: 'checkout_abandoned' }
  | { type: 'order_placed'; isCod: boolean; isFirst: boolean }
  | { type: 'order_fulfilled' }
  | { type: 'tier_entered'; tier: string }
  | { type: 'cod_reply' };

/** Trigger types an event can start. */
export function triggersFor(e: EventLike): TriggerType[] {
  switch (e.type) {
    case 'checkout_abandoned': return ['checkout_abandoned'];
    case 'order_placed': {
      const t: TriggerType[] = ['order_placed'];
      if (e.isCod) t.push('cod_order_placed');
      if (e.isFirst) t.push('first_order');
      return t;
    }
    case 'order_fulfilled': return ['order_fulfilled'];
    case 'tier_entered': return ['tier_entered'];
    default: return [];
  }
}

/** Per-automation filters on top of the trigger type (tier, minimum cart value). */
export function triggerConfigMatches(trigger: { type: TriggerType; config?: Record<string, unknown> }, e: { tier?: string; value?: number }): boolean {
  const c = trigger.config ?? {};
  if (trigger.type === 'tier_entered') {
    const want = c.tier ? String(c.tier) : '';
    if (want && want !== e.tier) return false;
  }
  const min = Number(c.minValue);
  if (Number.isFinite(min) && min > 0 && (e.value ?? 0) < min) return false;
  return true;
}

/**
 * Transactional sends ignore quiet hours and the weekly cap: COD
 * confirmation and order updates. Recovery, win-back and review asks are
 * marketing.
 */
export function messageKind(trigger: TriggerType): 'transactional' | 'marketing' {
  return trigger === 'cod_order_placed' || trigger === 'order_placed' || trigger === 'order_fulfilled' ? 'transactional' : 'marketing';
}

/* ── Holdout ──────────────────────────────────────────────────── */

/** FNV-1a 32-bit, mapped to [0, 1). Same input, same bucket, on every server. */
export function hashUnit(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h / 0x100000000;
}

/**
 * Whether this shopper is in the control group. Keyed on the automation and
 * the shopper (not the cart), so one person stays in one arm.
 */
export function isHeldOut(holdout: number, automationId: string, subjectKey: string): boolean {
  if (!(holdout > 0)) return false;
  return hashUnit(`${automationId}:${subjectKey}`) < Math.min(holdout, 0.5);
}

/* ── Timing ───────────────────────────────────────────────────── */

export const ATTRIBUTION_TAIL_MINUTES = 3 * 24 * 60;

export function totalWaitMinutes(steps: Step[]): number {
  return steps.reduce((s, x) => s + (x.kind === 'wait' ? Math.max(0, Number(x.minutes) || 0) : 0), 0);
}

/** Orders until this moment count for the run, treatment and control alike. */
export function attributeUntil(enteredAt: Date, steps: Step[]): Date {
  return new Date(enteredAt.getTime() + (totalWaitMinutes(steps) + ATTRIBUTION_TAIL_MINUTES) * 60_000);
}

export function describeWait(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) { const h = minutes / 60; return `${Number.isInteger(h) ? h : h.toFixed(1)} h`; }
  const d = minutes / 1440;
  return `${Number.isInteger(d) ? d : d.toFixed(1)} day${d === 1 ? '' : 's'}`;
}

/* ── Conditions ───────────────────────────────────────────────── */

export interface Facts {
  hasOrderedSinceEntry: boolean;
  isCod?: boolean;
  cartValue?: number;
  /** low | medium | high, from the checkout or the order. */
  risk?: string;
}

export function evaluateCondition(step: ConditionStep, f: Facts): boolean {
  switch (step.check) {
    case 'has_ordered_since_entry': return f.hasOrderedSinceEntry;
    case 'is_cod': return !!f.isCod;
    case 'cart_value_above': return (f.cartValue ?? 0) > Number(step.value ?? 0);
    case 'risk_is': return !!f.risk && String(f.risk).toLowerCase() === String(step.value ?? '').toLowerCase();
  }
}

/* ── State machine ────────────────────────────────────────────── */

export type Plan =
  | { type: 'complete' }
  | { type: 'wait'; minutes: number; next: number }
  | { type: 'send'; step: MessageStep; next: number }
  | { type: 'tag'; tag: string; next: number }
  | { type: 'goto'; next: number; detail: string }
  | { type: 'exit'; reason: string };

/**
 * What to do at `index`. Waits hand back the index after the wait, so a run
 * parked on a wait resumes on the next step; sends are retried in place by
 * the caller when they are deferred (quiet hours).
 */
export function planStep(steps: Step[], index: number, facts: Facts): Plan {
  const step = steps[index];
  if (!step) return { type: 'complete' };
  switch (step.kind) {
    case 'wait': return { type: 'wait', minutes: Math.max(0, Number(step.minutes) || 0), next: index + 1 };
    case 'message': return { type: 'send', step, next: index + 1 };
    case 'tag_order': return { type: 'tag', tag: step.tag, next: index + 1 };
    case 'exit': return { type: 'exit', reason: 'Reached exit step' };
    case 'condition': {
      const result = evaluateCondition(step, facts);
      const want = step.expect ?? true;
      if (result === want) return { type: 'goto', next: index + 1, detail: `${conditionLabel(step)}: ${result ? 'yes' : 'no'}` };
      if (step.ifFalse === 'exit') return { type: 'exit', reason: `${conditionLabel(step)}: ${result ? 'yes' : 'no'}` };
      if (step.ifFalse === 'skip') return { type: 'goto', next: index + 2, detail: `${conditionLabel(step)}: ${result ? 'yes' : 'no'}, skipped next step` };
      return { type: 'goto', next: index + 1, detail: `${conditionLabel(step)}: ${result ? 'yes' : 'no'}` };
    }
  }
}

export function conditionLabel(step: Pick<ConditionStep, 'check' | 'value'>): string {
  switch (step.check) {
    case 'has_ordered_since_entry': return 'Ordered since entering';
    case 'is_cod': return 'Cash on delivery';
    case 'cart_value_above': return `Value above ₹${Number(step.value ?? 0).toLocaleString('en-IN')}`;
    case 'risk_is': return `RTO risk is ${step.value ?? '?'}`;
  }
}

/* ── Discounts ────────────────────────────────────────────────── */

/** 'auto:15' → 15 capped at the workspace maximum; null for literal codes or nothing. */
export function autoDiscountPct(code: string | undefined, maxPct: number): number | null {
  const m = code?.match(/^auto:(\d+(?:\.\d+)?)$/i);
  if (!m) return null;
  const pct = Math.min(Number(m[1]), maxPct);
  return pct > 0 ? Math.round(pct) : 0;
}

/* ── Lift ─────────────────────────────────────────────────────── */

export const MIN_ARM_SIZE = 30;

/**
 * Conversion in the messaged group vs the control group. Null until both
 * arms have enough people for the comparison to mean anything.
 */
export function holdoutLift(s: { entered: number; heldOut: number; converted: number; heldOutConverted: number }):
  { treatmentRate: number; controlRate: number; liftPts: number; relative: number | null } | null {
  const treated = s.entered - s.heldOut;
  if (treated < MIN_ARM_SIZE || s.heldOut < MIN_ARM_SIZE) return null;
  const treatmentRate = s.converted / treated;
  const controlRate = s.heldOutConverted / s.heldOut;
  return { treatmentRate, controlRate, liftPts: (treatmentRate - controlRate) * 100, relative: controlRate > 0 ? (treatmentRate - controlRate) / controlRate : null };
}

/* ── Activation checks ────────────────────────────────────────── */

export interface TemplateInfo { name: string; language?: string; variables: number; hasUrlButton?: boolean }

/** Every reason this journey can't go live yet, in merchant words. Empty = ready. */
export function activationErrors(
  a: { trigger: { type: TriggerType; config?: Record<string, unknown> }; steps: Step[] },
  templates: TemplateInfo[] | null,
): string[] {
  const errs: string[] = [];
  const messages = a.steps.filter((s): s is MessageStep => s.kind === 'message');
  if (!messages.length) errs.push('Add at least one message step.');
  if (a.trigger.type === 'tier_entered' && !a.trigger.config?.tier) errs.push('Pick which customer group starts this journey.');
  if (a.trigger.type === 'days_since_order' && !(Number(a.trigger.config?.days) > 0)) errs.push('Set how many days after the order to start.');
  if (templates === null && messages.length) {
    errs.push('Could not load your approved templates from Zaptick.');
    return errs;
  }
  messages.forEach((m) => {
    const n = a.steps.indexOf(m) + 1;
    if (!m.template) { errs.push(`Step ${n}: choose an approved template.`); return; }
    const t = templates!.find((x) => x.name === m.template && (!m.language || !x.language || x.language === m.language));
    if (!t) { errs.push(`Step ${n}: “${m.template}” is not an approved template in Zaptick.`); return; }
    const filled = (m.params ?? []).filter((p) => p.trim()).length;
    if (filled < t.variables) errs.push(`Step ${n}: fill all ${t.variables} variables of “${m.template}”.`);
    if (t.hasUrlButton && !m.buttonUrl?.trim()) errs.push(`Step ${n}: set the link for the template's button.`);
  });
  a.steps.forEach((s, i) => {
    if (s.kind === 'tag_order' && !s.tag.trim()) errs.push(`Step ${i + 1}: enter a tag.`);
    if (s.kind === 'wait' && !(s.minutes > 0)) errs.push(`Step ${i + 1}: a wait must be longer than zero.`);
  });
  return errs;
}
