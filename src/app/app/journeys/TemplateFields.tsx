'use client';

/**
 * Template picking and variable mapping, shared by the journey builder and
 * the campaign form: choose an approved Zaptick template, see its body,
 * and map each {{n}} to a token or custom text.
 */
import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Input, Select } from '@/components/ui/forms';
import { cx } from '@/components/ui/kit';
import { TOKENS, previewBody, renderParam, renderParams, type MessageContext, type TokenScope } from '@/lib/messaging/variables';
import type { TemplateView } from '@/lib/automation/templates';

const CUSTOM = '__custom';
const LINK_TOKENS = new Set(['cart_path', 'cart_url', 'order_id', 'order_status_url']);
const CAMPAIGN_TOKENS = new Set(['first_name', 'name', 'store_name', 'discount_code']);
/** Token scopes; 'campaign' = what a broadcast knows about a customer (no cart or order). */
export type Scope = TokenScope | 'campaign';

export function tokensFor(scopes: Scope[], links = false) {
  if (scopes.includes('campaign')) return TOKENS.filter((t) => CAMPAIGN_TOKENS.has(t.token) && !links);
  return TOKENS.filter((t) => scopes.includes(t.scope) && (links ? LINK_TOKENS.has(t.token) : !['cart_path', 'order_id'].includes(t.token)));
}

/** A select of tokens with a free-text escape hatch. Value is "{{token}}" or literal text. */
export function TokenInput({ value, onChange, scopes, links, placeholder, disabled, id }: {
  value: string; onChange: (v: string) => void; scopes: Scope[]; links?: boolean; placeholder?: string; disabled?: boolean; id?: string;
}) {
  const options = tokensFor(scopes, links);
  const isToken = options.some((t) => `{{${t.token}}}` === value);
  const [custom, setCustom] = useState(!isToken && value !== '');
  const mode = isToken ? value : custom ? CUSTOM : '';
  return (
    <div className="flex min-w-0 flex-1 gap-2">
      <Select
        id={id}
        disabled={disabled}
        value={mode}
        onChange={(e) => {
          const v = e.target.value;
          if (v === CUSTOM) { setCustom(true); if (isToken) onChange(''); }
          else { setCustom(false); onChange(v); }
        }}
        className={cx(custom ? 'w-[44%] shrink-0' : 'w-full')}
        options={[
          { value: '', label: placeholder ?? 'Choose a value…' },
          ...options.map((t) => ({ value: `{{${t.token}}}`, label: t.label })),
          { value: CUSTOM, label: 'Custom text…' },
        ]}
      />
      {custom && (
        <Input disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Text; tokens like {{first_name}} work too" maxLength={300} />
      )}
    </div>
  );
}

export function TemplateSelect({ templates, value, language, onChange, disabled, id }: {
  templates: TemplateView[]; value: string; language?: string; onChange: (t: TemplateView | null) => void; disabled?: boolean; id?: string;
}) {
  const key = (t: { name: string; language?: string }) => `${t.name}::${t.language ?? ''}`;
  const current = templates.find((t) => t.name === value && (!language || !t.language || t.language === language));
  const missing = value && !current;
  return (
    <Select
      id={id}
      disabled={disabled}
      value={current ? key(current) : missing ? '__missing' : ''}
      onChange={(e) => onChange(templates.find((t) => key(t) === e.target.value) ?? null)}
      options={[
        { value: '', label: templates.length ? 'Choose an approved template…' : 'No approved templates in Zaptick' },
        ...(missing ? [{ value: '__missing', label: `${value} (not approved or deleted)` }] : []),
        ...templates.map((t) => ({ value: key(t), label: `${t.name} · ${t.language ?? '—'} · ${t.category.toLowerCase() || 'template'}` })),
      ]}
    />
  );
}

/** Body preview plus one mapping row per {{n}}. */
export function VariableMapper({ template, params, onParams, buttonUrl, onButtonUrl, scopes, sample, sampleLabel, disabled, discountCode }: {
  template: TemplateView;
  params: string[];
  onParams: (p: string[]) => void;
  buttonUrl?: string;
  onButtonUrl?: (v: string) => void;
  scopes: Scope[];
  sample: MessageContext;
  sampleLabel?: string;
  disabled?: boolean;
  /** For previews: shows the code that would be used. */
  discountCode?: string;
}) {
  const n = template.variables;
  const filled = Array.from({ length: n }, (_, i) => params[i] ?? '');
  const ctx = { ...sample, discountCode: discountCode?.startsWith('auto:') ? 'AUTO-CODE' : discountCode || sample.discountCode };
  const { values, missing } = renderParams(filled, ctx);
  const urlButton = template.buttons.find((b) => b.type === 'URL' && b.url && /\{\{\s*1\s*\}\}/.test(b.url));
  const renderedUrl = urlButton && buttonUrl ? urlButton.url!.replace(/\{\{\s*1\s*\}\}/, renderParam(buttonUrl, ctx).value) : undefined;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="flex flex-col gap-2.5">
        {n === 0 && <p className="text-[12.5px] text-ink-3">This template has no variables.</p>}
        {filled.map((p, i) => (
          <div key={i} className="flex items-center gap-2.5">
            <span className="num grid h-9 w-11 shrink-0 place-items-center rounded-lg bg-surface-2 font-mono text-[12px] text-ink-2 ring-1 ring-line">{`{{${i + 1}}}`}</span>
            <TokenInput
              disabled={disabled}
              value={p}
              scopes={scopes}
              onChange={(v) => { const next = [...filled]; next[i] = v; onParams(next); }}
            />
          </div>
        ))}
        {(urlButton || buttonUrl) && onButtonUrl && (
          <div className="mt-1 flex items-center gap-2.5">
            <span className="grid h-9 w-11 shrink-0 place-items-center rounded-lg bg-surface-2 text-[11px] font-medium text-ink-2 ring-1 ring-line" title="Dynamic URL button">Link</span>
            <TokenInput disabled={disabled} value={buttonUrl ?? ''} scopes={scopes} links onChange={onButtonUrl} placeholder="Button link ending…" />
          </div>
        )}
        {urlButton && <p className="text-[12px] text-ink-3">Button “{urlButton.text}” opens <span className="font-mono">{urlButton.url}</span>; the link value replaces {'{{1}}'}.</p>}
      </div>

      <div className="rounded-xl bg-sunken p-3 ring-1 ring-line">
        <div className="rounded-lg rounded-tl-none bg-surface p-3 text-[13px] leading-relaxed text-ink shadow-sm ring-1 ring-line">
          <p className="whitespace-pre-wrap break-words">{template.content ? previewBody(template.content, values) : <span className="text-ink-3">Zaptick didn&apos;t return this template&apos;s body.</span>}</p>
          {template.buttons.length > 0 && (
            <div className="mt-2.5 flex flex-col gap-1 border-t border-line pt-2">
              {template.buttons.map((b, i) => <span key={i} className="text-center text-[12.5px] font-medium text-trust">{b.text || b.type}</span>)}
            </div>
          )}
        </div>
        <p className="mt-2 text-[11.5px] text-ink-3">{sampleLabel ? `Preview filled from your latest ${sampleLabel}.` : 'Preview with fallback values: no carts or orders yet.'}</p>
        {renderedUrl && <p className="mt-1 break-all font-mono text-[11px] text-ink-3">{renderedUrl}</p>}
        {missing.length > 0 && (
          <p className="mt-1.5 flex items-start gap-1.5 text-[11.5px] text-warning-text">
            <AlertTriangle className="mt-px size-3 shrink-0" />
            Falls back for: {missing.join(', ')}
          </p>
        )}
      </div>
    </div>
  );
}
