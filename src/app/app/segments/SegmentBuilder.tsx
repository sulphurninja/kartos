'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { OPS_FOR, SEGMENT_FIELDS, type SegmentField } from '@/lib/segments/fields';
import { TIERS, TIER_ORDER } from '@/lib/rfm/tiers';
import type { SegmentRule } from '@/models/Segment';
import { ActionForm, Field, Input, Select, SubmitButton, btnClass, inputClass } from '@/components/ui/forms';
import { cx } from '@/components/ui/kit';
import { previewSegment, saveSegment } from './actions';

type Rule = { field: string; op: string; value: string | string[] };

const FIELD = Object.fromEntries(SEGMENT_FIELDS.map((f) => [f.id, f])) as Record<string, SegmentField>;

function defaultRule(field: string): Rule {
  const f = FIELD[field]!;
  const op = OPS_FOR[f.kind][0]!.op;
  if (f.kind === 'tier') return { field, op, value: [] };
  if (f.kind === 'boolean') return { field, op, value: 'true' };
  if (f.kind === 'days') return { field, op, value: '30' };
  return { field, op, value: f.kind === 'money' ? '1000' : '1' };
}

/** Rules as the server expects them: numbers as numbers, tiers as a list. */
function toRules(rules: Rule[]): SegmentRule[] {
  return rules.map((r) => {
    const kind = FIELD[r.field]?.kind;
    const value = kind === 'tier' ? (Array.isArray(r.value) ? r.value : [r.value]) : kind === 'boolean' ? String(r.value) : Number(r.value);
    return { field: r.field, op: r.op as SegmentRule['op'], value };
  });
}

function fromRules(rules: SegmentRule[]): Rule[] {
  return rules.filter((r) => FIELD[r.field]).map((r) => ({
    field: r.field, op: r.op,
    value: Array.isArray(r.value) ? r.value.map(String) : FIELD[r.field]!.kind === 'tier' ? [String(r.value)] : String(r.value ?? ''),
  }));
}

/**
 * Segment builder: match all/any, a list of rules, and a live audience
 * count computed on the server with the same compiler campaigns use.
 */
export function SegmentBuilder({ id, initial, canEdit }: { id?: string; initial: { name: string; match: 'all' | 'any'; rules: SegmentRule[] }; canEdit: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(initial.name);
  const [match, setMatch] = useState<'all' | 'any'>(initial.match);
  const [rules, setRules] = useState<Rule[]>(() => (initial.rules.length ? fromRules(initial.rules) : [defaultRule('tier')]));
  const [preview, setPreview] = useState<{ count: number; description: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, start] = useTransition();
  const serial = JSON.stringify(toRules(rules));

  useEffect(() => {
    const t = setTimeout(() => {
      start(async () => {
        const r = await previewSegment(match, JSON.parse(serial));
        if (r.ok && r.data) { setPreview(r.data); setErr(null); } else if (!r.ok) setErr(r.error);
      });
    }, 350);
    return () => clearTimeout(t);
  }, [serial, match]);

  const update = (i: number, patch: Partial<Rule>) => setRules((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <ActionForm
        action={saveSegment.bind(null, id ?? null)}
        onDone={(r) => { const d = r.ok ? (r.data as { id?: string } | undefined) : undefined; if (d?.id && !id) router.push(`/app/segments/${d.id}`); }}
        className="flex flex-col gap-5 rounded-xl bg-surface p-5 shadow-card ring-1 ring-line"
      >
        <Field label="Segment name" htmlFor="seg-name">
          <Input id="seg-name" name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Big spenders gone quiet" required maxLength={80} disabled={!canEdit} />
        </Field>
        <input type="hidden" name="match" value={match} />
        <input type="hidden" name="rules" value={serial} />

        <div>
          <div className="mb-3 flex items-center gap-2 text-[13px] text-ink-2">
            Customers who match
            <select value={match} onChange={(e) => setMatch(e.target.value as 'all' | 'any')} disabled={!canEdit} className={cx(inputClass, 'h-8 w-auto px-2')}>
              <option value="all">all</option>
              <option value="any">any</option>
            </select>
            of these rules
          </div>
          <ol className="flex flex-col gap-2">
            {rules.map((r, i) => {
              const f = FIELD[r.field]!;
              return (
                <li key={i} className="flex flex-wrap items-start gap-2 rounded-lg bg-surface-2/60 p-2.5 ring-1 ring-line">
                  <Select aria-label="Field" value={r.field} disabled={!canEdit} onChange={(e) => update(i, defaultRule(e.target.value))} options={SEGMENT_FIELDS.map((x) => ({ value: x.id, label: x.label }))} className="w-56" />
                  <Select aria-label="Operator" value={r.op} disabled={!canEdit} onChange={(e) => update(i, { op: e.target.value })} options={OPS_FOR[f.kind].map((o) => ({ value: o.op, label: o.label }))} className="w-40" />
                  {f.kind === 'tier' ? (
                    <div className="flex min-w-[220px] flex-1 flex-wrap gap-1.5">
                      {TIER_ORDER.map((t) => {
                        const on = (r.value as string[]).includes(t);
                        return (
                          <button key={t} type="button" disabled={!canEdit} onClick={() => update(i, { value: on ? (r.value as string[]).filter((x) => x !== t) : [...(r.value as string[]), t] })}
                            className={cx('h-7 rounded-md px-2 text-[12px] font-medium ring-1 transition-colors', on ? 'bg-brand text-brand-fg ring-brand' : 'bg-surface text-ink-2 ring-line hover:ring-line-strong')}>
                            {TIERS[t].label}
                          </button>
                        );
                      })}
                    </div>
                  ) : f.kind === 'boolean' ? (
                    <Select aria-label="Value" value={String(r.value)} disabled={!canEdit} onChange={(e) => update(i, { value: e.target.value })} options={[{ value: 'true', label: 'yes' }, { value: 'false', label: 'no' }]} className="w-28" />
                  ) : (
                    <div className="flex items-center gap-2">
                      <Input aria-label="Value" type="number" min={0} value={String(r.value)} disabled={!canEdit} onChange={(e) => update(i, { value: e.target.value })} className="w-32" />
                      {f.kind === 'days' && <span className="text-[12.5px] text-ink-3">days</span>}
                    </div>
                  )}
                  {canEdit && rules.length > 1 && (
                    <button type="button" aria-label="Remove rule" onClick={() => setRules((rs) => rs.filter((_, j) => j !== i))} className="ml-auto grid size-9 place-items-center rounded-lg text-ink-3 hover:bg-surface hover:text-danger">
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          {canEdit && rules.length < 20 && (
            <button type="button" onClick={() => setRules((rs) => [...rs, defaultRule('orders')])} className={btnClass('ghost', 'sm', 'mt-2')}>
              <Plus className="size-3.5" /> Add rule
            </button>
          )}
        </div>

        {canEdit ? (
          <div className="flex items-center gap-3 border-t border-line pt-4">
            <SubmitButton>{id ? 'Save changes' : 'Save segment'}</SubmitButton>
            {err && <span className="text-[12.5px] text-danger">{err}</span>}
          </div>
        ) : <p className="text-[12.5px] text-ink-3">Viewers can look but not change segments.</p>}
      </ActionForm>

      <aside className="rounded-xl bg-surface p-5 shadow-card ring-1 ring-line lg:sticky lg:top-24">
        <p className="text-[12px] font-medium text-ink-3">Audience right now</p>
        <p className="num mt-1 flex items-center gap-2 text-[30px] font-semibold tracking-[-0.03em]">
          {preview ? preview.count.toLocaleString('en-IN') : '–'}
          {loading && <Loader2 className="size-4 animate-spin text-ink-3" />}
        </p>
        <p className="text-[12.5px] text-ink-3">customers</p>
        {preview && <p className="mt-3 rounded-lg bg-surface-2 px-3 py-2 text-[12.5px] leading-relaxed text-ink-2">{preview.description}</p>}
        <p className="mt-3 text-[12px] leading-relaxed text-ink-3">Counts only customers who have ordered. Tiers update after each order sync.</p>
      </aside>
    </div>
  );
}
