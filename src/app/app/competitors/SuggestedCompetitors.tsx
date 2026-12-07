'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Plus, RefreshCw, Sparkles, X } from 'lucide-react';
import { btnClass, inputClass } from '@/components/ui/forms';
import { toast } from '@/components/ui/toast';
import { cx } from '@/components/ui/kit';
import { dismissSuggestion, findCompetitors, trackSuggested } from './actions';

export interface SuggestionView {
  name: string;
  domain: string;
  why: string;
  overlap: string;
  products?: number;
  medianPrice?: number;
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/**
 * Brands Kartos found for this workspace to track. Every one was checked to
 * be a live Shopify store; "Track" starts the catalogue and Meta ads reads.
 */
export function SuggestedCompetitors({ status, items, needsCategory, category, editable, aiReady, error }: {
  status: 'idle' | 'running' | 'ready' | 'failed';
  items: SuggestionView[];
  needsCategory: boolean;
  category?: string;
  editable: boolean;
  aiReady: boolean;
  error?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const [editing, setEditing] = useState(false);

  // While a scan runs, refresh until it lands.
  useEffect(() => {
    if (status !== 'running') return;
    const t = setInterval(() => start(() => router.refresh()), 5000);
    return () => clearInterval(t);
  }, [status, router]);

  if (!aiReady) return null;

  const find = async (fd: FormData) => {
    setBusy('find');
    const r = await findCompetitors(fd);
    setBusy(null);
    if (!r.ok) { toast.error(r.error); return; }
    setEditing(false);
    toast(r.message ?? 'Looking');
    router.refresh();
  };

  const categoryForm = (
    <form action={find} className="flex flex-col gap-2 sm:flex-row">
      <input name="category" required maxLength={200} defaultValue={category} placeholder="What do you sell? e.g. Ayurvedic skincare for women" className={cx(inputClass, 'flex-1')} />
      <button type="submit" disabled={busy === 'find'} className={btnClass('primary', 'md')}>
        {busy === 'find' ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}Find competitors
      </button>
    </form>
  );

  return (
    <section className="rounded-xl bg-surface p-5 shadow-card ring-1 ring-line">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-[14px] font-semibold"><Sparkles className="size-4 text-[var(--lime-ink,#4d7c0f)]" />Suggested competitors</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-3">
            {status === 'running' ? 'Scanning the market and checking each brand’s store…'
              : needsCategory ? 'Tell us what you sell and Kartos finds the brands competing for your shoppers.'
                : 'Brands competing for your shoppers. Each one was checked as a live store we can track; Track also links their Meta ads.'}
          </p>
        </div>
        {editable && !needsCategory && status !== 'running' && (
          <div className="flex gap-1.5">
            <button type="button" onClick={() => setEditing((v) => !v)} className={btnClass('ghost', 'sm')}>{category ? 'Change category' : 'Add category'}</button>
            <button type="button" disabled={busy === 'find'} onClick={() => find(new FormData())} className={btnClass('secondary', 'sm')}>
              {busy === 'find' ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}Find more
            </button>
          </div>
        )}
      </header>

      {(needsCategory || editing) && editable && <div className="mt-4">{categoryForm}</div>}

      {status === 'running' && (
        <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => <li key={i} className="h-[132px] animate-pulse rounded-xl bg-surface-2 ring-1 ring-line" />)}
        </ul>
      )}

      {status !== 'running' && items.length > 0 && (
        <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {items.map((s) => (
            <li key={s.domain} className="group relative flex flex-col rounded-xl bg-surface-2 p-4 ring-1 ring-line">
              {editable && (
                <button
                  type="button"
                  aria-label={`Not a competitor: ${s.name}`}
                  title="Not a competitor"
                  onClick={async () => { setBusy(`x:${s.domain}`); await dismissSuggestion(s.domain); setBusy(null); router.refresh(); }}
                  className="absolute right-2 top-2 rounded-md p-1 text-ink-3 opacity-0 transition hover:bg-surface hover:text-ink group-hover:opacity-100"
                >
                  <X className="size-3.5" />
                </button>
              )}
              <div className="flex items-center gap-2.5">
                <img src={`https://www.google.com/s2/favicons?domain=${s.domain}&sz=64`} alt="" className="size-7 rounded-md bg-surface ring-1 ring-line" />
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-semibold">{s.name}</p>
                  <a href={`https://${s.domain}`} target="_blank" rel="noreferrer" className="block truncate text-[11.5px] text-ink-3 hover:text-ink">{s.domain}</a>
                </div>
              </div>
              <span className="mt-3 w-fit rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-medium text-ink-2 ring-1 ring-line">{s.overlap}</span>
              <p className="mt-2 line-clamp-3 flex-1 text-[12.5px] leading-relaxed text-ink-2">{s.why}</p>
              <div className="mt-3 flex items-center justify-between gap-2">
                <p className="num text-[11.5px] text-ink-3">
                  {s.products != null ? `${s.products >= 250 ? '250+' : s.products} products` : ''}
                  {s.medianPrice ? ` · median ${inr(s.medianPrice)}` : ''}
                </p>
                {editable && (
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={async () => {
                      setBusy(s.domain);
                      const r = await trackSuggested(s.domain);
                      setBusy(null);
                      if (!r.ok) { toast.error(r.error); return; }
                      toast(r.message ?? 'Tracking');
                      router.refresh();
                    }}
                    className={btnClass('primary', 'sm')}
                  >
                    {busy === s.domain ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}Track
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {status === 'ready' && !items.length && !needsCategory && (
        <p className="mt-4 text-[12.5px] text-ink-3">No new brands to suggest right now. Add a category or try “Find more” later.</p>
      )}
      {status === 'failed' && <p className="mt-4 rounded-lg bg-danger-bg px-3 py-2 text-[12px] text-danger">The last scan failed{error ? `: ${error}` : ''}. Try “Find more”.</p>}
    </section>
  );
}
