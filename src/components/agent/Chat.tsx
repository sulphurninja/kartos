'use client';

import { Fragment, useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { ArrowUp, Check, Loader2, Square, Trash2 } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import type { Proposal } from '@/lib/agent/tools';
import { applyProposal } from '@/app/app/agent/actions';
import { btnClass } from '@/components/ui/forms';
import { toast } from '@/components/ui/toast';
import { cx } from '@/components/ui/kit';

type Msg = { role: 'user' | 'assistant'; content: string; tools?: string[]; proposals?: Array<{ id: string; proposal: Proposal }>; error?: string };

const SUGGESTIONS = [
  'How did revenue do this week compared with last week?',
  'Which products sold best in the last 30 days?',
  'How bad is RTO on COD orders, and which pincodes are worst?',
  'How many customers spent over ₹5,000 but haven’t ordered in 90 days?',
  'What should I do first today?',
  'Any competitor price drops this week?',
];

const PRESET_LABEL: Record<string, string> = {
  cart_recovery: 'Cart recovery', cod_confirmation: 'COD confirmation', review_request: 'Review requests', second_order: 'Second-order nudge',
  winback: 'Win-back', replenishment: 'Replenishment reminders', welcome: 'Welcome series',
};

/** Minimal formatting: paragraphs, "- " bullets, **bold** and /app links. */
function Rich({ text }: { text: string }) {
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*|\/app\/[\w\-/?=&]+)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) return <b key={i} className="font-semibold">{part.slice(2, -2)}</b>;
    if (part.startsWith('/app/')) return <Link key={i} href={part} className="font-medium text-brand underline-offset-2 hover:underline">{part}</Link>;
    return <Fragment key={i}>{part}</Fragment>;
  });
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="flex flex-col gap-2.5">
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l))) {
          return <ul key={i} className="flex list-disc flex-col gap-1 pl-5">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ''))}</li>)}</ul>;
        }
        return <p key={i} className="whitespace-pre-wrap">{inline(b.replace(/^#+\s*/gm, ''))}</p>;
      })}
    </div>
  );
}

function ProposalCard({ p, canAct }: { p: Proposal; canAct: boolean }) {
  const [state, setState] = useState<'idle' | 'done'>('idle');
  const [href, setHref] = useState<string | undefined>();
  const [pending, start] = useTransition();
  const approve = () => start(async () => {
    const r = await applyProposal(p.kind === 'install_preset' ? { kind: 'install_preset', preset: p.preset } : { kind: 'create_segment', name: p.name, match: p.match, rules: p.rules });
    if (!r.ok) { toast.error(r.error); return; }
    setState('done');
    setHref(r.data?.href);
    if (r.message) toast(r.message);
  });
  return (
    <div className="mt-3 rounded-xl bg-surface p-4 ring-1 ring-[color-mix(in_oklab,var(--hit)_40%,var(--border))]">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-brand">Proposal · needs your approval</p>
      <p className="mt-1 text-[14px] font-semibold">
        {p.kind === 'create_segment' ? <>Save segment “{p.name}” <span className="num font-normal text-ink-3">· {p.count.toLocaleString('en-IN')} customers</span></> : <>Set up the {PRESET_LABEL[p.preset] ?? p.preset} journey (as a draft)</>}
      </p>
      {p.kind === 'create_segment' && <p className="mt-0.5 text-[12.5px] text-ink-3">{p.description}</p>}
      <p className="mt-1.5 text-[13px] text-ink-2">{p.reason}</p>
      <div className="mt-3 flex items-center gap-2">
        {state === 'done' ? (
          <>
            <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-success-text"><Check className="size-3.5" />Done</span>
            {href && <Link href={href} className={btnClass('secondary', 'sm')}>Open</Link>}
          </>
        ) : canAct ? (
          <button type="button" onClick={approve} disabled={pending} className={btnClass('primary', 'sm')}>
            {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}Approve
          </button>
        ) : <span className="text-[12px] text-ink-3">Viewers can’t approve changes.</span>}
      </div>
    </div>
  );
}

/** The agent chat panel. History lives in this component only. */
export function Chat({ canAct, storeName }: { canAct: boolean; storeName?: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [msgs, status]);
  useEffect(() => { box.current?.focus(); }, []);

  const patchLast = (fn: (m: Msg) => Msg) => setMsgs((xs) => [...xs.slice(0, -1), fn(xs[xs.length - 1]!)]);

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    const history = [...msgs.filter((m) => m.content.trim()).map((m) => ({ role: m.role, content: m.content })), { role: 'user' as const, content: q }].slice(-30);
    setMsgs((xs) => [...xs, { role: 'user', content: q }, { role: 'assistant', content: '' }]);
    setInput('');
    setBusy(true);
    setStatus('Thinking');
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      const res = await fetch('/api/agent/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: history }), signal: ctl.signal });
      if (!res.ok || !res.body) {
        const e = await res.json().catch(() => ({ error: 'The agent is unavailable right now.' }));
        patchLast((m) => ({ ...m, error: e.error ?? 'The agent is unavailable right now.' }));
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const e = JSON.parse(line) as { type: string; text?: string; label?: string; error?: string; id?: string; proposal?: Proposal };
          if (e.type === 'text' && e.text) { setStatus(null); patchLast((m) => ({ ...m, content: m.content + e.text })); }
          else if (e.type === 'tool') { setStatus(e.label ?? 'Working'); patchLast((m) => ({ ...m, tools: [...(m.tools ?? []), e.label ?? ''], content: m.content && !m.content.endsWith('\n') ? `${m.content}\n\n` : m.content })); }
          else if (e.type === 'proposal' && e.proposal) patchLast((m) => ({ ...m, proposals: [...(m.proposals ?? []), { id: e.id ?? String(Math.random()), proposal: e.proposal! }] }));
          else if (e.type === 'error') patchLast((m) => ({ ...m, error: e.error }));
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') patchLast((m) => ({ ...m, error: 'Connection lost. Try again.' }));
    } finally {
      setBusy(false);
      setStatus(null);
      abort.current = null;
    }
  }

  return (
    <div className="flex min-h-[560px] flex-col overflow-hidden rounded-xl bg-surface shadow-card ring-1 ring-line">
      <div className="flex-1 overflow-y-auto px-5 py-5" style={{ maxHeight: 'calc(100vh - 300px)' }}>
        {msgs.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-10 text-center">
            <span className="grid size-11 place-items-center rounded-2xl bg-brand-subtle text-brand"><G.Spark className="size-5" /></span>
            <p className="mt-3 text-[15px] font-semibold">Ask about {storeName ?? 'your store'}</p>
            <p className="mt-1 max-w-[440px] text-[13px] text-ink-3">Answers come from your own orders, customers, carts and messages. Anything that changes data is shown as a proposal for you to approve.</p>
            <div className="mt-6 grid w-full max-w-[640px] gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => send(s)} className="rounded-lg bg-surface-2/60 px-3 py-2.5 text-left text-[13px] text-ink-2 ring-1 ring-line transition-colors hover:bg-surface-2 hover:text-ink">{s}</button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="flex flex-col gap-5">
            {msgs.map((m, i) => (
              <li key={i} className={cx('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
                <div className={cx('max-w-[760px] text-[14px] leading-relaxed', m.role === 'user' ? 'rounded-2xl rounded-br-md bg-brand px-4 py-2.5 text-brand-fg' : 'w-full text-ink')}>
                  {m.role === 'assistant' && m.tools?.length ? (
                    <p className="mb-2 flex flex-wrap gap-1.5">{[...new Set(m.tools)].map((t) => <span key={t} className="rounded-md bg-surface-2 px-2 py-0.5 text-[11.5px] text-ink-3 ring-1 ring-line">{t}</span>)}</p>
                  ) : null}
                  {m.role === 'assistant' ? (m.content ? <Rich text={m.content} /> : null) : <p className="whitespace-pre-wrap">{m.content}</p>}
                  {m.proposals?.map((p) => <ProposalCard key={p.id} p={p.proposal} canAct={canAct} />)}
                  {m.error && <p className="mt-2 rounded-lg bg-danger-bg px-3 py-2 text-[13px] text-danger">{m.error}</p>}
                </div>
              </li>
            ))}
            {status && <li className="flex items-center gap-2 text-[13px] text-ink-3"><Loader2 className="size-3.5 animate-spin" />{status}…</li>}
          </ol>
        )}
        <div ref={end} />
      </div>

      <form onSubmit={(e) => { e.preventDefault(); void send(input); }} className="flex items-end gap-2 border-t border-line bg-surface-2/40 p-3">
        {msgs.length > 0 && !busy && (
          <button type="button" onClick={() => setMsgs([])} title="Clear conversation" aria-label="Clear conversation" className="grid size-9 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-surface hover:text-ink"><Trash2 className="size-4" /></button>
        )}
        <textarea
          ref={box}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(input); } }}
          placeholder="Ask about revenue, customers, COD, carts…"
          maxLength={4000}
          className="max-h-40 min-h-9 flex-1 resize-none rounded-lg bg-surface px-3 py-2 text-[14px] outline-none ring-1 ring-line-strong placeholder:text-ink-4 focus:ring-2 focus:ring-brand"
        />
        {busy ? (
          <button type="button" onClick={() => abort.current?.abort()} className={btnClass('secondary', 'lg')} aria-label="Stop"><Square className="size-3.5" />Stop</button>
        ) : (
          <button type="submit" disabled={!input.trim()} className={btnClass('primary', 'lg')} aria-label="Send"><ArrowUp className="size-4" /></button>
        )}
      </form>
    </div>
  );
}
