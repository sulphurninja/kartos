import { describe, it, expect } from 'vitest';
import type { Step } from '@/models/Automation';
import {
  activationErrors, attributeUntil, autoDiscountPct, hashUnit, holdoutLift, isHeldOut, messageKind, planStep, totalWaitMinutes, triggerConfigMatches, triggersFor,
} from './logic';

const steps: Step[] = [
  { id: 'w1', kind: 'wait', minutes: 30 },
  { id: 'm1', kind: 'message', channel: 'whatsapp', template: 'cart_1', params: ['{{first_name}}'] },
  { id: 'c1', kind: 'condition', check: 'has_ordered_since_entry', expect: false, ifFalse: 'exit' },
  { id: 'c2', kind: 'condition', check: 'is_cod', ifFalse: 'skip' },
  { id: 't1', kind: 'tag_order', tag: 'cod-nudged' },
  { id: 'w2', kind: 'wait', minutes: 1440 },
  { id: 'x', kind: 'exit' },
];
const facts = { hasOrderedSinceEntry: false };

describe('triggers', () => {
  it('fans an order out to the right trigger types', () => {
    expect(triggersFor({ type: 'order_placed', isCod: true, isFirst: true })).toEqual(['order_placed', 'cod_order_placed', 'first_order']);
    expect(triggersFor({ type: 'order_placed', isCod: false, isFirst: false })).toEqual(['order_placed']);
    expect(triggersFor({ type: 'cod_reply' })).toEqual([]);
  });
  it('matches tier and minimum value config', () => {
    expect(triggerConfigMatches({ type: 'tier_entered', config: { tier: 'at_risk' } }, { tier: 'at_risk' })).toBe(true);
    expect(triggerConfigMatches({ type: 'tier_entered', config: { tier: 'at_risk' } }, { tier: 'lost' })).toBe(false);
    expect(triggerConfigMatches({ type: 'checkout_abandoned', config: { minValue: 500 } }, { value: 499 })).toBe(false);
    expect(triggerConfigMatches({ type: 'checkout_abandoned', config: {} }, { value: 10 })).toBe(true);
  });
  it('classifies message kind', () => {
    expect(messageKind('cod_order_placed')).toBe('transactional');
    expect(messageKind('order_fulfilled')).toBe('transactional');
    expect(messageKind('checkout_abandoned')).toBe('marketing');
    expect(messageKind('tier_entered')).toBe('marketing');
  });
});

describe('holdout', () => {
  it('is deterministic and roughly proportional', () => {
    expect(hashUnit('abc')).toBe(hashUnit('abc'));
    expect(isHeldOut(0, 'a', 'b')).toBe(false);
    let held = 0;
    for (let i = 0; i < 4000; i++) if (isHeldOut(0.1, 'auto1', `cust${i}`)) held++;
    expect(held / 4000).toBeGreaterThan(0.08);
    expect(held / 4000).toBeLessThan(0.12);
    expect(isHeldOut(0.1, 'auto1', 'cust7')).toBe(isHeldOut(0.1, 'auto1', 'cust7'));
  });
  it('caps at half', () => {
    let held = 0;
    for (let i = 0; i < 2000; i++) if (isHeldOut(0.9, 'a', String(i))) held++;
    expect(held / 2000).toBeLessThan(0.55);
  });
});

describe('planStep', () => {
  it('walks waits, sends, conditions, tags and exit', () => {
    expect(planStep(steps, 0, facts)).toEqual({ type: 'wait', minutes: 30, next: 1 });
    expect(planStep(steps, 1, facts)).toMatchObject({ type: 'send', next: 2 });
    expect(planStep(steps, 2, facts)).toMatchObject({ type: 'goto', next: 3 });
    expect(planStep(steps, 2, { hasOrderedSinceEntry: true })).toMatchObject({ type: 'exit' });
    expect(planStep(steps, 3, { ...facts, isCod: false })).toMatchObject({ type: 'goto', next: 5 });
    expect(planStep(steps, 3, { ...facts, isCod: true })).toMatchObject({ type: 'goto', next: 4 });
    expect(planStep(steps, 4, facts)).toEqual({ type: 'tag', tag: 'cod-nudged', next: 5 });
    expect(planStep(steps, 6, facts)).toMatchObject({ type: 'exit' });
    expect(planStep(steps, 7, facts)).toEqual({ type: 'complete' });
  });
  it('evaluates value and risk checks', () => {
    const s: Step[] = [
      { id: 'a', kind: 'condition', check: 'cart_value_above', value: 999, ifFalse: 'exit' },
      { id: 'b', kind: 'condition', check: 'risk_is', value: 'high', ifFalse: 'exit' },
    ];
    expect(planStep(s, 0, { ...facts, cartValue: 1000 }).type).toBe('goto');
    expect(planStep(s, 0, { ...facts, cartValue: 999 }).type).toBe('exit');
    expect(planStep(s, 1, { ...facts, risk: 'HIGH' }).type).toBe('goto');
    expect(planStep(s, 1, { ...facts, risk: 'low' }).type).toBe('exit');
  });
});

describe('timing and discounts', () => {
  it('sums waits and adds a 3-day attribution tail', () => {
    expect(totalWaitMinutes(steps)).toBe(1470);
    const t0 = new Date('2026-01-01T00:00:00Z');
    expect(attributeUntil(t0, steps).getTime() - t0.getTime()).toBe((1470 + 4320) * 60_000);
  });
  it('caps auto discounts', () => {
    expect(autoDiscountPct('auto:15', 10)).toBe(10);
    expect(autoDiscountPct('auto:5', 10)).toBe(5);
    expect(autoDiscountPct('WELCOME10', 10)).toBeNull();
    expect(autoDiscountPct(undefined, 10)).toBeNull();
    expect(autoDiscountPct('auto:10', 0)).toBe(0);
  });
});

describe('holdoutLift', () => {
  it('needs both arms to be big enough', () => {
    expect(holdoutLift({ entered: 100, heldOut: 10, converted: 20, heldOutConverted: 1 })).toBeNull();
  });
  it('compares conversion rates', () => {
    const l = holdoutLift({ entered: 1000, heldOut: 100, converted: 180, heldOutConverted: 10 })!;
    expect(l.treatmentRate).toBeCloseTo(0.2);
    expect(l.controlRate).toBeCloseTo(0.1);
    expect(l.liftPts).toBeCloseTo(10);
    expect(l.relative).toBeCloseTo(1);
  });
});

describe('activationErrors', () => {
  const t = [{ name: 'cart_1', variables: 1 }, { name: 'cart_btn', variables: 0, hasUrlButton: true }];
  it('passes a complete journey', () => {
    expect(activationErrors({ trigger: { type: 'checkout_abandoned' }, steps }, t)).toEqual([]);
  });
  it('flags blank templates, missing variables, button links and config', () => {
    const errs = activationErrors({
      trigger: { type: 'tier_entered', config: {} },
      steps: [
        { id: 'a', kind: 'message', channel: 'whatsapp', template: '' },
        { id: 'b', kind: 'message', channel: 'whatsapp', template: 'cart_1', params: [''] },
        { id: 'c', kind: 'message', channel: 'whatsapp', template: 'cart_btn' },
        { id: 'd', kind: 'message', channel: 'whatsapp', template: 'gone' },
      ],
    }, t);
    expect(errs).toHaveLength(5);
  });
  it('reports when templates could not load', () => {
    expect(activationErrors({ trigger: { type: 'order_placed' }, steps }, null)[0]).toMatch(/Could not load/);
  });
});
