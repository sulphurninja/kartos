'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, Clock, Filter, Flag, Loader2, Plus, Trash2 } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { btnClass, Field, Input, Select, Switch } from '@/components/ui/forms';
import { toast } from '@/components/ui/toast';
import { Badge, cx } from '@/components/ui/kit';
import { STEP_INFO, TRIGGER_INFO, TRIGGER_ORDER } from '@/lib/automation/catalog';
import { conditionLabel, describeWait } from '@/lib/automation/logic';
import type { MessageContext, TokenScope } from '@/lib/messaging/variables';
import type { TemplateView } from '@/lib/automation/templates';
import type { ConditionStep, MessageStep, Step, StepStat, TriggerType } from '@/models/Automation';
import { saveJourney, sendTestMessage } from '../actions';
import { TemplateSelect, VariableMapper } from '../TemplateFields';

export interface BuilderJourney {
  name: string;
  trigger: { type: TriggerType; config: Record<string, unknown> };
  steps: Step[];
  exitOnOrder: boolean;
  holdout: number;
}

const ICON = { wait: Clock, message: G.Message, condition: Filter, tag_order: G.Offer, exit: Flag } as const;
const newId = (kind: string) => `${kind.replace('_', '')}-${Math.random().toString(36).slice(2, 8)}`;

function blank(kind: Step['kind']): Step {
  const id = newId(kind);
  switch (kind) {
    case 'wait': return { id, kind, minutes: 1440 };
    case 'message': return { id, kind, channel: 'whatsapp', template: '', language: 'en', params: [] };
    case 'condition': return { id, kind, check: 'has_ordered_since_entry', expect: false, ifFalse: 'exit' };
    case 'tag_order': return { id, kind, tag: '' };
    case 'exit': return { id, kind };
  }
}

function scopesFor(trigger: TriggerType): TokenScope[] {
  const s = TRIGGER_INFO[trigger].subject;
  return s === 'cart' ? ['any', 'cart'] : s === 'order' ? ['any', 'order'] : ['any'];
}

export function Builder({
  id, initial, templates, templatesError, connected, sample, sampleLabel, stepStats, editable, maxDiscountPct, tiers, live,
}: {
  id: string;
  initial: BuilderJourney;
  templates: TemplateView[] | null;
  templatesError?: string;
  connected: boolean;
  sample: MessageContext;
  sampleLabel?: string;
  stepStats: Record<string, StepStat>;
  editable: boolean;
  maxDiscountPct: number;
  tiers: Array<{ id: string; label: string }>;
  live: boolean;
}) {
  const router = useRouter();
  const [j, setJ] = useState<BuilderJourney>(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [saving, startSave] = useTransition();
  const [testPhone, setTestPhone] = useState('');
  const dirty = JSON.stringify(j) !== saved;
  const scopes = scopesFor(j.trigger.type);

  const set = <K extends keyof BuilderJourney>(k: K, v: BuilderJourney[K]) => setJ((p) => ({ ...p, [k]: v }));
  const setConfig = (k: string, v: unknown) => setJ((p) => {
    const config = { ...p.trigger.config };
    if (v === undefined || v === '' || v === false) delete config[k]; else config[k] = v;
    return { ...p, trigger: { ...p.trigger, config } };
  });
  const setStep = (i: number, s: Step) => setJ((p) => ({ ...p, steps: p.steps.map((x, k) => (k === i ? s : x)) }));
  const move = (i: number, d: -1 | 1) => setJ((p) => {
    const steps = [...p.steps];
    const k = i + d;
    if (k < 0 || k >= steps.length) return p;
    [steps[i], steps[k]] = [steps[k]!, steps[i]!];
    return { ...p, steps };
  });
  const remove = (i: number) => setJ((p) => ({ ...p, steps: p.steps.filter((_, k) => k !== i) }));
  const add = (kind: Step['kind'], at?: number) => setJ((p) => {
    const steps = [...p.steps];
    steps.splice(at ?? steps.length, 0, blank(kind));
    return { ...p, steps };
  });

  const save = () => startSave(async () => {
    const r = await saveJourney(id, j);
    if (r.ok) { setSaved(JSON.stringify(j)); toast(r.message ?? 'Saved'); router.refresh(); }
    else toast.error(r.error);
  });

  const timeline = useMemo(() => {
    let t = 0;
    return j.steps.map((s) => { const at = t; if (s.kind === 'wait') t += Number(s.minutes) || 0; return at; });
  }, [j.steps]);

  return (
    <div className="flex flex-col gap-5">
      {/* Save bar */}
      <div className="sticky top-2 z-20 flex flex-wrap items-center gap-3 rounded-xl bg-surface/95 px-4 py-2.5 shadow-card ring-1 ring-line backdrop-blur">
        <Input aria-label="Journey name" value={j.name} onChange={(e) => set('name', e.target.value)} maxLength={80} disabled={!editable} className="h-8 max-w-[340px] font-medium" />
        <span className="text-[12.5px] text-ink-3">{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
        <div className="ml-auto flex items-center gap-2">
          {live && dirty && <span className="text-[12px] text-warning-text">Live: changes apply to shoppers already in it</span>}
          <button type="button" onClick={() => { setJ(JSON.parse(saved)); }} disabled={!dirty || saving} className={btnClass('ghost', 'sm')}>Discard</button>
          <button type="button" onClick={save} disabled={!dirty || saving || !editable} className={btnClass('primary', 'sm')}>
            {saving && <Loader2 className="size-3.5 animate-spin" />}Save
          </button>
        </div>
      </div>

      {/* Trigger */}
      <section className="rounded-xl bg-surface p-5 shadow-card ring-1 ring-line">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">Starts when</p>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <Field label="Trigger" htmlFor="b-trigger">
            <Select id="b-trigger" disabled={!editable} value={j.trigger.type}
              onChange={(e) => setJ((p) => ({ ...p, trigger: { type: e.target.value as TriggerType, config: e.target.value === 'days_since_order' ? { days: 30 } : e.target.value === 'tier_entered' ? { tier: 'at_risk' } : {} } }))}
              options={TRIGGER_ORDER.map((t) => ({ value: t, label: TRIGGER_INFO[t].label }))} />
          </Field>
          <p className="self-end pb-2 text-[13px] text-ink-2">Runs every time {TRIGGER_INFO[j.trigger.type].sentence}. One run per {TRIGGER_INFO[j.trigger.type].subject === 'cart' ? 'cart' : TRIGGER_INFO[j.trigger.type].subject === 'order' ? 'order' : 'customer per month'}.</p>

          {j.trigger.type === 'tier_entered' && (
            <Field label="Customer group" htmlFor="b-tier">
              <Select id="b-tier" disabled={!editable} value={String(j.trigger.config.tier ?? '')} onChange={(e) => setConfig('tier', e.target.value)}
                options={[{ value: '', label: 'Choose a group…' }, ...tiers.map((t) => ({ value: t.id, label: t.label }))]} />
            </Field>
          )}
          {j.trigger.type === 'days_since_order' && (
            <>
              <Field label="Days after the order" htmlFor="b-days" hint="Checked hourly. Orders older than this when you switch on are not back-filled.">
                <Input id="b-days" type="number" min={1} max={365} disabled={!editable} value={String(j.trigger.config.days ?? '')}
                  onChange={(e) => setConfig('days', e.target.value ? Math.round(Number(e.target.value)) : undefined)} />
              </Field>
              <div className="flex flex-col gap-2.5 pt-6">
                {([['requireFulfilled', 'Only shipped orders (skips RTO)'], ['onlyIfNoReorder', 'Only if they haven’t ordered again'], ['firstOrderOnly', 'Only their first order']] as const).map(([k, label]) => (
                  <label key={k} className="flex items-center gap-2.5 text-[13px]">
                    <Switch checked={!!j.trigger.config[k]} disabled={!editable} onChange={(v) => setConfig(k, v)} label={label} />{label}
                  </label>
                ))}
              </div>
            </>
          )}
          {j.trigger.type === 'checkout_abandoned' && (
            <Field label="Minimum cart value (optional)" htmlFor="b-min" hint="Skip tiny carts.">
              <Input id="b-min" type="number" min={0} disabled={!editable} value={String(j.trigger.config.minValue ?? '')} placeholder="₹0"
                onChange={(e) => setConfig('minValue', e.target.value ? Number(e.target.value) : undefined)} />
            </Field>
          )}
        </div>

        <div className="mt-5 grid gap-4 border-t border-line pt-4 md:grid-cols-2">
          <label className="flex items-start gap-3 text-[13px]">
            <Switch checked={j.exitOnOrder} disabled={!editable} onChange={(v) => set('exitOnOrder', v)} label="Stop when they order" />
            <span><span className="font-medium">Stop when they order</span><span className="block text-[12px] text-ink-3">Any new order ends the journey and is credited to it. Turn off for order updates and review asks.</span></span>
          </label>
          <Field label="Control group" htmlFor="b-holdout" hint={j.exitOnOrder ? 'A share of shoppers gets no messages, so you can see what the journey really adds.' : 'Needs “Stop when they order” to measure.'}>
            <Select id="b-holdout" disabled={!editable || !j.exitOnOrder} value={String(j.holdout)} onChange={(e) => set('holdout', Number(e.target.value))}
              options={[{ value: '0', label: 'None' }, { value: '0.05', label: '5% held out' }, { value: '0.1', label: '10% held out' }, { value: '0.2', label: '20% held out' }]} />
          </Field>
        </div>
      </section>

      {/* Steps */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">Steps</p>
        <div className="flex items-center gap-2">
          <Input aria-label="Test WhatsApp number" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="Test number, e.g. 98765 43210" className="h-8 w-[220px]" inputMode="tel" />
        </div>
      </div>

      {templatesError && <p className="rounded-lg bg-danger-bg px-3 py-2 text-[12.5px] text-danger">Could not load templates from Zaptick: {templatesError}</p>}
      {!connected && <p className="rounded-lg bg-warning-bg px-3 py-2 text-[12.5px] text-warning-text">Zaptick isn&apos;t connected, so templates can&apos;t be chosen yet. Connect it in Integrations.</p>}

      <ol className="flex flex-col gap-3">
        {j.steps.map((s, i) => {
          const Icon = ICON[s.kind];
          const st = stepStats[s.id];
          return (
            <li key={s.id} className="rounded-xl bg-surface shadow-card ring-1 ring-line">
              <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5">
                <span className="num grid size-6 place-items-center rounded-full bg-brand-subtle text-[11.5px] font-semibold text-brand">{i + 1}</span>
                <Icon className="size-4 text-ink-3" />
                <span className="text-[13.5px] font-semibold">{STEP_INFO[s.kind].label}</span>
                <span className="text-[12px] text-ink-3">{timeline[i]! > 0 ? `at ${describeWait(timeline[i]!)}` : 'immediately'}</span>
                {st && (
                  <span className="num ml-2 text-[12px] text-ink-3">
                    {s.kind === 'message'
                      ? <>{st.sent ?? 0} sent{(st.failed ?? 0) > 0 && <span className="text-danger"> · {st.failed} failed</span>}{(st.skipped ?? 0) > 0 && <> · {st.skipped} skipped</>}</>
                      : <>{st.reached ?? 0} passed</>}
                  </span>
                )}
                {editable && (
                  <div className="ml-auto flex items-center gap-0.5">
                    <IconBtn label="Move up" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp className="size-3.5" /></IconBtn>
                    <IconBtn label="Move down" onClick={() => move(i, 1)} disabled={i === j.steps.length - 1}><ArrowDown className="size-3.5" /></IconBtn>
                    <IconBtn label="Remove step" onClick={() => remove(i)}><Trash2 className="size-3.5" /></IconBtn>
                  </div>
                )}
              </div>
              <div className="p-4">
                {s.kind === 'wait' && <WaitEditor step={s} onChange={(x) => setStep(i, x)} disabled={!editable} />}
                {s.kind === 'message' && (
                  <MessageEditor
                    journeyId={id} step={s} onChange={(x) => setStep(i, x)} disabled={!editable} templates={templates}
                    scopes={scopes} sample={sample} sampleLabel={sampleLabel} maxDiscountPct={maxDiscountPct} testPhone={testPhone}
                  />
                )}
                {s.kind === 'condition' && <ConditionEditor step={s} onChange={(x) => setStep(i, x)} disabled={!editable} />}
                {s.kind === 'tag_order' && (
                  <Field label="Tag" hint="Added to the order in Shopify. Needs an order: works for order journeys, or carts that later convert.">
                    <Input value={s.tag} disabled={!editable} maxLength={40} placeholder="e.g. whatsapp-confirmed" onChange={(e) => setStep(i, { ...s, tag: e.target.value })} />
                  </Field>
                )}
                {s.kind === 'exit' && <p className="text-[13px] text-ink-3">The journey ends here for everyone who reaches this step.</p>}
              </div>
            </li>
          );
        })}
      </ol>

      {editable && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-line-strong px-4 py-3">
          <Plus className="size-4 text-ink-3" />
          <span className="mr-1 text-[13px] text-ink-3">Add a step</span>
          {(['wait', 'message', 'condition', 'tag_order', 'exit'] as const).map((k) => {
            const Icon = ICON[k];
            return <button key={k} type="button" onClick={() => add(k)} className={btnClass('secondary', 'sm')}><Icon className="size-3.5" />{STEP_INFO[k].label}</button>;
          })}
        </div>
      )}
      {!j.steps.length && <p className="text-center text-[13px] text-ink-3">No steps yet. Add a message to get started.</p>}
    </div>
  );
}

function IconBtn({ children, label, onClick, disabled }: { children: React.ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-ink disabled:opacity-30">
      {children}
    </button>
  );
}

function WaitEditor({ step, onChange, disabled }: { step: Extract<Step, { kind: 'wait' }>; onChange: (s: Step) => void; disabled: boolean }) {
  const initialUnit = step.minutes % 1440 === 0 ? 1440 : step.minutes % 60 === 0 ? 60 : 1;
  const [unit, setUnit] = useState(initialUnit);
  const amount = Math.round((step.minutes / unit) * 100) / 100;
  return (
    <div className="flex items-center gap-2">
      <span className="text-[13px] text-ink-2">Wait</span>
      <Input type="number" min={1} disabled={disabled} value={String(amount)} className="w-24"
        onChange={(e) => onChange({ ...step, minutes: Math.max(1, Math.round(Number(e.target.value || 0) * unit)) })} />
      <Select disabled={disabled} value={String(unit)} className="w-32"
        onChange={(e) => { const u = Number(e.target.value); setUnit(u); onChange({ ...step, minutes: Math.max(1, Math.round(amount * u)) }); }}
        options={[{ value: '1', label: 'minutes' }, { value: '60', label: 'hours' }, { value: '1440', label: 'days' }]} />
      <span className="text-[12.5px] text-ink-3">then continue</span>
    </div>
  );
}

function ConditionEditor({ step, onChange, disabled }: { step: ConditionStep; onChange: (s: Step) => void; disabled: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px]">
      <span className="text-ink-2">Continue only if</span>
      <Select disabled={disabled} value={step.check} className="w-56"
        onChange={(e) => onChange({ ...step, check: e.target.value as ConditionStep['check'], value: e.target.value === 'risk_is' ? 'high' : e.target.value === 'cart_value_above' ? 999 : undefined })}
        options={[
          { value: 'has_ordered_since_entry', label: 'they have ordered since entering' },
          { value: 'is_cod', label: 'the order or cart is COD' },
          { value: 'cart_value_above', label: 'the value is above' },
          { value: 'risk_is', label: 'RTO risk is' },
        ]} />
      {step.check === 'cart_value_above' && (
        <Input type="number" min={0} disabled={disabled} className="w-28" value={String(step.value ?? '')} onChange={(e) => onChange({ ...step, value: Number(e.target.value || 0) })} />
      )}
      {step.check === 'risk_is' && (
        <Select disabled={disabled} className="w-28" value={String(step.value ?? 'high')} onChange={(e) => onChange({ ...step, value: e.target.value })}
          options={[{ value: 'low', label: 'low' }, { value: 'medium', label: 'medium' }, { value: 'high', label: 'high' }]} />
      )}
      <Select disabled={disabled} className="w-24" value={step.expect === false ? 'no' : 'yes'} onChange={(e) => onChange({ ...step, expect: e.target.value === 'yes' })}
        options={[{ value: 'yes', label: 'is true' }, { value: 'no', label: 'is false' }]} />
      <span className="text-ink-2">otherwise</span>
      <Select disabled={disabled} className="w-44" value={step.ifFalse === 'continue' ? 'exit' : step.ifFalse} onChange={(e) => onChange({ ...step, ifFalse: e.target.value as ConditionStep['ifFalse'] })}
        options={[{ value: 'exit', label: 'end the journey' }, { value: 'skip', label: 'skip the next step' }]} />
      <Badge className="ml-1">{conditionLabel(step)}</Badge>
    </div>
  );
}

function MessageEditor({ journeyId, step, onChange, disabled, templates, scopes, sample, sampleLabel, maxDiscountPct, testPhone }: {
  journeyId: string; step: MessageStep; onChange: (s: Step) => void; disabled: boolean; templates: TemplateView[] | null;
  scopes: TokenScope[]; sample: MessageContext; sampleLabel?: string; maxDiscountPct: number; testPhone: string;
}) {
  const [testing, startTest] = useTransition();
  const template = templates?.find((t) => t.name === step.template && (!step.language || !t.language || t.language === step.language));
  const auto = step.discountCode?.startsWith('auto:');
  const discountMode = !step.discountCode ? 'none' : auto ? step.discountCode : 'fixed';
  const [fixedOpen, setFixedOpen] = useState(discountMode === 'fixed');
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_260px]">
        <Field label="Template">
          {templates
            ? <TemplateSelect templates={templates} value={step.template} language={step.language} disabled={disabled}
                onChange={(t) => onChange(t
                  ? { ...step, template: t.name, language: t.language, params: Array.from({ length: t.variables }, (_, k) => step.params?.[k] ?? ''), buttonUrl: t.hasUrlButton ? step.buttonUrl ?? '' : undefined }
                  : { ...step, template: '' })} />
            : <Input value={step.template} disabled placeholder="Connect Zaptick to choose a template" />}
        </Field>
        <Field label="Discount" hint={auto || discountMode === 'none' ? `Auto codes are single-use, valid 7 days, capped at ${maxDiscountPct}% (Settings).` : 'Use {{discount_code}} in a variable to show it.'}>
          <Select disabled={disabled} value={auto ? step.discountCode! : fixedOpen || discountMode === 'fixed' ? 'fixed' : 'none'}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'fixed') { setFixedOpen(true); onChange({ ...step, discountCode: auto ? '' : step.discountCode ?? '' }); }
              else { setFixedOpen(false); onChange({ ...step, discountCode: v === 'none' ? undefined : v }); }
            }}
            options={[
              { value: 'none', label: 'No discount' },
              ...[5, 10, 15, 20].map((p) => ({ value: `auto:${p}`, label: `Unique ${Math.min(p, maxDiscountPct)}% code${p > maxDiscountPct ? ` (capped from ${p}%)` : ''}` })),
              { value: 'fixed', label: 'A code I already have…' },
            ]} />
          {fixedOpen && !auto && (
            <Input disabled={disabled} value={step.discountCode ?? ''} placeholder="e.g. WELCOME10" maxLength={40}
              onChange={(e) => onChange({ ...step, discountCode: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })} />
          )}
        </Field>
      </div>

      {template && (
        <VariableMapper
          template={template} params={step.params ?? []} onParams={(p) => onChange({ ...step, params: p })}
          buttonUrl={step.buttonUrl} onButtonUrl={(v) => onChange({ ...step, buttonUrl: v })}
          scopes={scopes} sample={sample} sampleLabel={sampleLabel} disabled={disabled} discountCode={step.discountCode}
        />
      )}
      {!template && step.template && templates && <p className="text-[12.5px] text-danger">“{step.template}” isn&apos;t an approved template in Zaptick any more. Choose another.</p>}
      {!step.template && <p className="text-[12.5px] text-ink-3">Pick the approved template this step sends. Suggested variables: {(step.params ?? []).filter(Boolean).join(', ') || 'none'}.</p>}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={!step.template || !testPhone.trim() || testing}
          title={!testPhone.trim() ? 'Enter a test number above the steps' : undefined}
          onClick={() => startTest(async () => {
            const r = await sendTestMessage(journeyId, step, testPhone);
            if (r.ok) toast(r.message ?? 'Test sent'); else toast.error(r.error);
          })}
          className={cx(btnClass('secondary', 'sm'))}
        >
          {testing ? <Loader2 className="size-3.5 animate-spin" /> : <G.Message className="size-3.5" />}Send test
        </button>
      </div>
    </div>
  );
}
