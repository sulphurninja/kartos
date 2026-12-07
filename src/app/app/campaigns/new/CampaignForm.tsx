'use client';

import { useEffect, useState, useTransition } from 'react';
import { Loader2 } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { Field, Input, Select, btnClass } from '@/components/ui/forms';
import { toast } from '@/components/ui/toast';
import { cx } from '@/components/ui/kit';
import type { MessageContext } from '@/lib/messaging/variables';
import type { TemplateView } from '@/lib/automation/templates';
import { TemplateSelect, VariableMapper } from '../../journeys/TemplateFields';
import { createCampaign, previewAudience } from '../actions';

export function CampaignForm({ segments, preselect, templates, sample, sampleLabel, timezone, defaultLater, canSend }: {
  segments: Array<{ id: string; name: string; summary: string }>;
  preselect?: string;
  templates: TemplateView[];
  sample: MessageContext;
  sampleLabel?: string;
  timezone: string;
  defaultLater: string;
  canSend: boolean;
}) {
  const initialSeg = preselect && segments.some((s) => s.id === preselect) ? preselect : '';
  const [name, setName] = useState(() => (initialSeg ? `${segments.find((s) => s.id === initialSeg)!.name} broadcast` : ''));
  const [kind, setKind] = useState<'segment' | 'all'>(initialSeg || segments.length ? 'segment' : 'all');
  const [segmentId, setSegmentId] = useState(initialSeg || segments[0]?.id || '');
  const [count, setCount] = useState<number | null>(null);
  const [counting, startCount] = useTransition();
  const [template, setTemplate] = useState<TemplateView | null>(null);
  const [params, setParams] = useState<string[]>([]);
  const [buttonUrl, setButtonUrl] = useState('');
  const [discountCode, setDiscountCode] = useState('');
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [scheduledAt, setScheduledAt] = useState(defaultLater);
  const [confirming, setConfirming] = useState(false);
  const [sending, startSend] = useTransition();

  useEffect(() => {
    if (kind === 'segment' && !segmentId) { setCount(null); return; }
    startCount(async () => {
      const r = await previewAudience({ kind, segmentId: kind === 'segment' ? segmentId : undefined });
      setCount(r.ok ? r.data?.count ?? 0 : null);
      if (!r.ok) toast.error(r.error);
    });
  }, [kind, segmentId]);

  const filled = template ? params.slice(0, template.variables).filter((p) => p.trim()).length : 0;
  const ready = !!name.trim() && !!template && filled >= (template?.variables ?? 0) && (!template?.hasUrlButton || !!buttonUrl.trim())
    && (kind === 'all' || !!segmentId) && (count ?? 0) > 0 && (when === 'now' || !!scheduledAt);
  const audienceLabel = kind === 'all' ? 'all customers with a phone' : segments.find((s) => s.id === segmentId)?.name ?? 'segment';

  const submit = () => startSend(async () => {
    const r = await createCampaign({
      name, audience: { kind, segmentId: kind === 'segment' ? segmentId : undefined },
      template: template?.name ?? '', language: template?.language, params: params.slice(0, template?.variables ?? 0),
      buttonUrl: buttonUrl || undefined, discountCode: discountCode || undefined, when, scheduledAt: when === 'later' ? scheduledAt : undefined,
    });
    if (r && !r.ok) { toast.error(r.error); setConfirming(false); }
  });

  return (
    <div className="flex flex-col gap-5">
      <Panel n={1} title="Who gets it">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Audience" htmlFor="c-aud">
            <Select id="c-aud" value={kind === 'all' ? '__all' : segmentId}
              onChange={(e) => { if (e.target.value === '__all') setKind('all'); else { setKind('segment'); setSegmentId(e.target.value); } }}
              options={[...segments.map((s) => ({ value: s.id, label: s.name })), { value: '__all', label: 'All customers with a phone' }]} />
          </Field>
          <div className="flex items-end gap-3 pb-1">
            <span className="grid size-9 place-items-center rounded-lg bg-brand-subtle text-brand"><G.Customers className="size-4" /></span>
            <div>
              <p className="num text-[20px] font-semibold leading-none">{counting ? <Loader2 className="size-4 animate-spin text-ink-3" /> : count == null ? '—' : count.toLocaleString('en-IN')}</p>
              <p className="mt-1 text-[12px] text-ink-3">customers with a WhatsApp number</p>
            </div>
          </div>
        </div>
        {kind === 'segment' && segmentId && <p className="mt-2 text-[12.5px] text-ink-3">{segments.find((s) => s.id === segmentId)?.summary}</p>}
        {!segments.length && <p className="mt-2 text-[12.5px] text-ink-3">No saved segments yet. Build one in <a className="font-medium text-brand" href="/app/segments">Segments</a> to target a group.</p>}
        {count === 0 && !counting && <p className="mt-2 text-[12.5px] text-warning-text">No one in this audience has a phone number.</p>}
      </Panel>

      <Panel n={2} title="What they get">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Campaign name" htmlFor="c-name"><Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Diwali early access" /></Field>
          <Field label="Template" hint="Marketing templates approved in Zaptick.">
            <TemplateSelect templates={templates} value={template?.name ?? ''} language={template?.language}
              onChange={(t) => { setTemplate(t); setParams(Array.from({ length: t?.variables ?? 0 }, (_, i) => params[i] ?? (i === 0 ? '{{first_name}}' : ''))); if (!t?.hasUrlButton) setButtonUrl(''); }} />
          </Field>
        </div>
        {template && (
          <div className="mt-4 flex flex-col gap-4">
            {template.category && template.category !== 'MARKETING' && (
              <p className="text-[12.5px] text-warning-text">This is a {template.category.toLowerCase()} template. Meta expects promotional broadcasts to use Marketing templates.</p>
            )}
            <VariableMapper template={template} params={params} onParams={setParams} buttonUrl={buttonUrl} onButtonUrl={setButtonUrl}
              scopes={['campaign']} sample={sample} sampleLabel={sampleLabel} discountCode={discountCode} />
            <Field label="Discount code (optional)" hint="An existing Shopify code. Map {{discount_code}} to a variable to show it." className="max-w-[320px]">
              <Input value={discountCode} onChange={(e) => setDiscountCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))} maxLength={40} placeholder="e.g. DIWALI15" />
            </Field>
          </div>
        )}
      </Panel>

      <Panel n={3} title="When">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex rounded-lg bg-surface-2 p-0.5 ring-1 ring-line">
            {(['now', 'later'] as const).map((w) => (
              <button key={w} type="button" onClick={() => setWhen(w)} className={cx('h-8 rounded-md px-3 text-[13px] font-medium', when === w ? 'bg-surface text-ink shadow-sm ring-1 ring-line' : 'text-ink-3')}>
                {w === 'now' ? 'Send now' : 'Schedule'}
              </button>
            ))}
          </div>
          {when === 'later' && (
            <Field label={`Date and time (${timezone})`} htmlFor="c-at">
              <Input id="c-at" type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} className="w-[240px]" />
            </Field>
          )}
        </div>
        <p className="mt-3 text-[12.5px] text-ink-3">Sent in batches of about 100 a minute. Quiet hours and the weekly message cap from Settings apply, so some shoppers may be skipped or sent later.</p>
      </Panel>

      {confirming ? (
        <div className="rise flex flex-wrap items-center gap-4 rounded-xl bg-brand-subtle px-5 py-4 ring-1 ring-[color-mix(in_oklab,var(--brand)_25%,transparent)]">
          <p className="min-w-0 flex-1 text-[13.5px] text-ink">
            Send <b>{template?.name}</b> to <b className="num">{(count ?? 0).toLocaleString('en-IN')}</b> {audienceLabel} {when === 'now' ? 'now' : `on ${scheduledAt.replace('T', ' at ')}`}? This can be paused, but sent messages can&apos;t be recalled.
          </p>
          <button type="button" onClick={() => setConfirming(false)} disabled={sending} className={btnClass('ghost', 'md')}>Back</button>
          <button type="button" onClick={submit} disabled={sending} className={btnClass('primary', 'md')}>
            {sending && <Loader2 className="size-3.5 animate-spin" />}Confirm and {when === 'now' ? 'send' : 'schedule'}
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-end gap-3">
          {!canSend && <span className="text-[12.5px] text-ink-3">Viewers can&apos;t send campaigns.</span>}
          <button type="button" disabled={!ready || !canSend} onClick={() => setConfirming(true)} className={btnClass('primary', 'lg')}>Review and {when === 'now' ? 'send' : 'schedule'}</button>
        </div>
      )}
    </div>
  );
}

function Panel({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl bg-surface p-5 shadow-card ring-1 ring-line">
      <div className="mb-4 flex items-center gap-2.5">
        <span className="num grid size-6 place-items-center rounded-full bg-ink text-[11.5px] font-semibold text-canvas">{n}</span>
        <h2 className="text-[14.5px] font-semibold">{title}</h2>
      </div>
      {children}
    </section>
  );
}
