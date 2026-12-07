'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Loader2, X } from 'lucide-react';
import type { Move } from '@/lib/agent/moves';
import { AREA_LABEL } from '@/lib/agent/moves';
import { approveMove, dismissMove } from '@/app/app/agent/actions';
import { btnClass } from '@/components/ui/forms';
import { toast } from '@/components/ui/toast';
import { cx } from '@/components/ui/kit';

/**
 * The agent's open moves as an inbox. With `keyboard`, j/k move the
 * selection, a approves and d dismisses. Approving runs the real action
 * on the server and opens what it created.
 */
export function MovesList({ moves, keyboard = false, compact = false, canAct = true }: { moves: Move[]; keyboard?: boolean; compact?: boolean; canAct?: boolean }) {
  const router = useRouter();
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [, start] = useTransition();
  const list = moves.filter((m) => !gone.has(m.id));
  const refs = useRef<Array<HTMLLIElement | null>>([]);

  const decide = (m: Move, kind: 'approve' | 'dismiss') => {
    if (!canAct || busy) return;
    setBusy(m.id);
    start(async () => {
      const r = kind === 'approve' ? await approveMove(m.id) : await dismissMove(m.id);
      setBusy(null);
      if (!r.ok) { toast.error(r.error); return; }
      setGone((g) => new Set(g).add(m.id));
      if (r.message) toast(r.message);
      if (kind === 'approve' && r.data?.href) router.push(r.data.href);
      else router.refresh();
    });
  };

  useEffect(() => {
    if (!keyboard) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const cur = list[Math.min(sel, list.length - 1)];
      if (e.key === 'j') { setSel((s) => Math.min(s + 1, list.length - 1)); e.preventDefault(); }
      else if (e.key === 'k') { setSel((s) => Math.max(s - 1, 0)); e.preventDefault(); }
      else if (e.key === 'a' && cur) { decide(cur, 'approve'); e.preventDefault(); }
      else if (e.key === 'd' && cur) { decide(cur, 'dismiss'); e.preventDefault(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => { refs.current[sel]?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  if (!list.length) {
    return <p className="px-1 py-6 text-center text-[13px] text-ink-3">Nothing needs a decision right now. New moves appear as your data changes.</p>;
  }

  return (
    <ul className="flex flex-col gap-2.5">
      {list.map((m, i) => {
        const on = keyboard && i === Math.min(sel, list.length - 1);
        return (
          <li
            key={m.id}
            ref={(el) => { refs.current[i] = el; }}
            onMouseEnter={() => keyboard && setSel(i)}
            className={cx('rounded-xl bg-surface p-4 ring-1 transition-shadow', on ? 'ring-2 ring-brand' : 'ring-line')}
          >
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">
              <span className="size-1.5 rounded-full bg-hit" />
              {AREA_LABEL[m.area]}
            </div>
            <p className="mt-1.5 text-[14px] font-semibold leading-snug">{m.title}</p>
            {!compact && <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{m.why}</p>}
            {m.impact && <p className="num mt-1.5 text-[12.5px] font-medium text-success-text">{m.impact}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" disabled={!canAct || busy === m.id} onClick={() => decide(m, 'approve')} className={btnClass('primary', 'sm')}>
                {busy === m.id ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                {m.action.label}
              </button>
              <button type="button" disabled={!canAct || busy === m.id} onClick={() => decide(m, 'dismiss')} className={btnClass('ghost', 'sm')}>
                <X className="size-3.5" /> Dismiss
              </button>
              {!canAct && <span className="text-[12px] text-ink-3">Viewers can’t approve moves.</span>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
