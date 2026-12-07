'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, CornerDownLeft } from 'lucide-react';
import type { IconType } from '@/components/brand/glyphs';
import * as G from '@/components/brand/glyphs';
import { ALL_VIEWS } from '@/lib/nav';

interface Item { id: string; label: string; hint: string; href: string; icon?: IconType; ask?: boolean }

const JUMPS: Item[] = ALL_VIEWS.map((v) => ({ id: v.href, label: v.label, hint: v.line, href: v.href, icon: v.icon }));

const PROMPTS = [
  'Why did revenue change this week?',
  'Which pincodes have the worst RTO?',
  'Who are my best customers going cold?',
];

/**
 * One bar for asking and going. Typing filters pages; Enter on the first
 * row sends the text to the agent as a question.
 */
export function CommandBar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setI(0);
    requestAnimationFrame(() => input.current?.focus());
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const term = q.trim().toLowerCase();
    if (!term) return [...PROMPTS.map((p) => ({ id: p, label: p, hint: 'Ask the agent', href: `/app/agent?q=${encodeURIComponent(p)}`, ask: true })), ...JUMPS];
    const jumps = JUMPS.filter((j) => `${j.label} ${j.hint}`.toLowerCase().includes(term));
    return [...jumps, { id: 'ask', label: `Ask: “${q.trim()}”`, hint: 'Agent', href: `/app/agent?q=${encodeURIComponent(q.trim())}`, ask: true }];
  }, [q]);

  if (!open) return null;

  const go = (item?: Item) => {
    if (!item) return;
    onClose();
    router.push(item.href);
  };

  return (
    <div role="dialog" aria-modal aria-label="Search or ask" className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]">
      <button aria-label="Close" onClick={onClose} className="palette-scrim absolute inset-0 bg-ink/25 backdrop-blur-[2px]" />
      <div className="palette-in relative w-full max-w-[620px] overflow-hidden rounded-2xl bg-surface shadow-pop ring-1 ring-line">
        <div className="flex items-center gap-3 border-b border-line px-4">
          <G.Spark className="size-4 shrink-0 text-brand" />
          <input
            ref={input}
            value={q}
            onChange={(e) => { setQ(e.target.value); setI(0); }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(x + 1, items.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
              else if (e.key === 'Enter') { e.preventDefault(); go(items[i]); }
            }}
            placeholder="Jump to a page, or ask the agent a question"
            className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-4 focus-visible:outline-none"
          />
          <kbd className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[10.5px] text-ink-3 ring-1 ring-line">esc</kbd>
        </div>
        <ul className="max-h-[400px] overflow-y-auto p-1.5">
          {items.map((it, idx) => {
            const Icon = it.ask ? G.Spark : it.icon ?? ArrowRight;
            return (
              <li key={it.id + idx}>
                <button
                  onMouseMove={() => setI(idx)}
                  onClick={() => go(it)}
                  className={`flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left ${idx === i ? 'bg-surface-2' : ''}`}
                >
                  <span className={`grid size-7 shrink-0 place-items-center rounded-md ring-1 ${it.ask ? 'bg-brand-subtle text-brand ring-transparent' : 'bg-surface text-ink-3 ring-line'}`}>
                    <Icon className="size-3.5" strokeWidth={2} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">{it.label}</span>
                    <span className="block truncate text-[12px] text-ink-3">{it.hint}</span>
                  </span>
                  {idx === i && <CornerDownLeft className="size-3.5 text-ink-3" />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-[11.5px] text-ink-3">
          <span><kbd className="font-mono">↑↓</kbd> move</span>
          <span><kbd className="font-mono">↵</kbd> open</span>
          <span className="ml-auto"><kbd className="font-mono">G</kbd> then a letter jumps from anywhere</span>
        </div>
      </div>
    </div>
  );
}
