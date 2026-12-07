'use client';

import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { ActionForm, CopyField, Dialog, Field, Input, SubmitButton, btnClass } from '@/components/ui/forms';
import { Badge, cx, type Tone } from '@/components/ui/kit';
import { BrandMark } from '@/components/brand/IntegrationLogo';
import { saveRecoverySettings } from './actions';

export interface TimelineItem { at: string; label: string; detail?: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'brand' }
export interface MessageItem { at: string; template?: string; status: string; error?: string; channel: string }

export interface CheckoutView {
  id: string;
  who: string;
  phone?: string;
  email?: string;
  source: string;
  sourceId: string;
  status: string;
  statusLabel: string;
  statusTone: Tone;
  stage: string;
  dropStage?: string;
  total: string;
  items: Array<{ title: string; qty: number; price: string; image?: string }>;
  address?: string;
  recoveryUrl?: string;
  providerRisk?: string;
  utm?: string;
  recovered?: string;
  orderId?: string;
  timeline: TimelineItem[];
  messages: MessageItem[];
}

const DOT: Record<TimelineItem['tone'], string> = {
  neutral: 'bg-ink-4', success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger', brand: 'bg-brand',
};
const MSG_TONE: Record<string, Tone> = { sent: 'neutral', delivered: 'info', read: 'success', replied: 'success', failed: 'danger', skipped: 'warning', queued: 'neutral' };

/** Copy the recovery link from a table row. */
export function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      title="Copy recovery link"
      onClick={async (e) => {
        e.stopPropagation();
        await navigator.clipboard.writeText(url);
        setDone(true);
        setTimeout(() => setDone(false), 1400);
      }}
      className="relative z-10 inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-ink-2 ring-1 ring-line transition-colors hover:bg-surface-2 hover:text-ink"
    >
      {done ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

/** Row detail: who, what, and everything that happened to this cart. */
export function CheckoutDetail({ c }: { c: CheckoutView }) {
  return (
    <Dialog
      side
      title={c.who}
      description={`${c.source} checkout · ${c.total}`}
      trigger={
        <button type="button" className="relative z-10 text-left">
          <span className="block font-medium text-ink hover:underline">{c.who}</span>
          {(c.phone || c.email) && <span className="block text-[12px] text-ink-3">{c.phone ?? c.email}</span>}
        </button>
      }
    >
      <div className="flex flex-col gap-6 text-[13px]">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={c.statusTone} dot>{c.statusLabel}</Badge>
          <Badge><BrandMark id={c.sourceId} label={c.source} size={13} /></Badge>
          <Badge>{c.stage}{c.dropStage ? ` · ${c.dropStage}` : ''}</Badge>
          {c.providerRisk && <Badge tone={c.providerRisk === 'high' ? 'danger' : c.providerRisk === 'medium' ? 'warning' : 'neutral'}>{c.sourceId === 'gokwik' ? <BrandMark id="gokwik" label={`GoKwik RTO risk: ${c.providerRisk}`} size={13} /> : `RTO risk: ${c.providerRisk}`}</Badge>}
          {c.recovered && <Badge tone="success">Recovered {c.recovered}</Badge>}
        </div>

        <dl className="grid grid-cols-[110px_1fr] gap-x-4 gap-y-2">
          {c.phone && <><dt className="text-ink-3">Phone</dt><dd className="num">{c.phone}</dd></>}
          {c.email && <><dt className="text-ink-3">Email</dt><dd className="break-all">{c.email}</dd></>}
          {c.address && <><dt className="text-ink-3">Ships to</dt><dd>{c.address}</dd></>}
          {c.utm && <><dt className="text-ink-3">Came from</dt><dd>{c.utm}</dd></>}
          {c.orderId && <><dt className="text-ink-3">Order</dt><dd className="num">#{c.orderId}</dd></>}
        </dl>

        <section>
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">Cart</h3>
          {c.items.length ? (
            <ul className="divide-y divide-line rounded-lg ring-1 ring-line">
              {c.items.map((i, idx) => (
                <li key={idx} className="flex items-center gap-3 px-3 py-2">
                  {i.image
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={i.image} alt="" className="size-8 shrink-0 rounded object-cover ring-1 ring-line" />
                    : <span className="size-8 shrink-0 rounded bg-surface-2 ring-1 ring-line" />}
                  <span className="min-w-0 flex-1 truncate">{i.title}</span>
                  <span className="num text-ink-3">×{i.qty}</span>
                  <span className="num w-20 text-right">{i.price}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-ink-3">The checkout did not send its items.</p>}
        </section>

        {c.recoveryUrl && (
          <div className="flex flex-col gap-2">
            <CopyField label="Recovery link" value={c.recoveryUrl} />
            <a href={c.recoveryUrl} target="_blank" rel="noreferrer" className={btnClass('ghost', 'sm', 'self-start')}><ExternalLink className="size-3.5" />Open checkout</a>
          </div>
        )}

        <section>
          <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">Timeline</h3>
          <ol className="relative flex flex-col gap-3 border-l border-line pl-4">
            {c.timeline.map((t, i) => (
              <li key={i} className="relative">
                <span className={cx('absolute -left-[21px] top-1.5 size-2 rounded-full ring-2 ring-surface', DOT[t.tone])} />
                <p className="font-medium">{t.label}</p>
                <p className="text-[12px] text-ink-3">{t.at}{t.detail ? ` · ${t.detail}` : ''}</p>
              </li>
            ))}
          </ol>
        </section>

        <section>
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">Recovery messages</h3>
          {c.messages.length ? (
            <ul className="divide-y divide-line rounded-lg ring-1 ring-line">
              {c.messages.map((m, i) => (
                <li key={i} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{m.template ?? 'Message'}</span>
                    <span className="block text-[12px] text-ink-3">{m.channel} · {m.at}{m.error ? ` · ${m.error}` : ''}</span>
                  </span>
                  <Badge tone={MSG_TONE[m.status] ?? 'neutral'}>{m.status}</Badge>
                </li>
              ))}
            </ul>
          ) : <p className="text-ink-3">No recovery messages for this cart yet.</p>}
        </section>
      </div>
    </Dialog>
  );
}

/** Recovery timing and discount ceiling. */
export function RecoverySettings({ firstNudgeMinutes, maxDiscountPct, canAdmin }: { firstNudgeMinutes: number; maxDiscountPct: number; canAdmin: boolean }) {
  return (
    <Dialog
      title="Recovery settings"
      description="When a cart counts as abandoned, and the most a recovery message may offer."
      trigger={<button type="button" className={btnClass('secondary', 'md')}>Settings</button>}
    >
      {(close) => (
        <ActionForm action={saveRecoverySettings} onDone={(r) => r.ok && close()} className="flex flex-col gap-4">
          {!canAdmin && <p className="rounded-lg bg-warning-bg px-3 py-2 text-[12.5px] text-warning-text">Only workspace admins can change these.</p>}
          <Field label="First nudge after (minutes)" htmlFor="fnm" hint="A Shopify checkout quiet this long is marked abandoned and the recovery journey starts. GoKwik carts start right away, because GoKwik only sends them once the shopper has left.">
            <Input id="fnm" name="firstNudgeMinutes" type="number" min={5} max={1440} defaultValue={firstNudgeMinutes} disabled={!canAdmin} />
          </Field>
          <Field label="Largest recovery discount (%)" htmlFor="mdp" hint="Recovery journeys and the agent never offer more than this.">
            <Input id="mdp" name="maxDiscountPct" type="number" min={0} max={50} step={1} defaultValue={maxDiscountPct} disabled={!canAdmin} />
          </Field>
          {canAdmin && <div><SubmitButton>Save</SubmitButton></div>}
        </ActionForm>
      )}
    </Dialog>
  );
}
