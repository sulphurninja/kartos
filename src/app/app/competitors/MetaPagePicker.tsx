'use client';

/* eslint-disable @next/next/no-img-element */
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Search } from 'lucide-react';
import { Dialog, Input, btnClass } from '@/components/ui/forms';
import { toast } from '@/components/ui/toast';
import { IntegrationLogo } from '@/components/brand/IntegrationLogo';
import { findMetaPages, setMetaPage, type PageChoice } from './actions';

/**
 * Pick the exact Facebook page whose ads to track. Keyword search in the Ad
 * Library mixes brands (marketplaces that stock them show up too), so the
 * merchant chooses from the pages actually advertising under that name.
 */
export function MetaPagePicker({ id, name, current, primary }: { id: string; name: string; current?: string; primary?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState(current ?? name);
  const [choices, setChoices] = useState<PageChoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searching, startSearch] = useTransition();
  const [saving, setSaving] = useState<string | null>(null);

  const search = () => startSearch(async () => {
    setError(null);
    setChoices(null);
    const r = await findMetaPages(id, q);
    if (r.ok) setChoices(r.data ?? []); else setError(r.error);
  });

  return (
    <Dialog
      title={current ? `Change ${name}’s Meta page` : `Track ${name}’s Meta ads`}
      description="Kartos reads their active ads from Meta’s public Ad Library once a day, and AI analyses each new one."
      trigger={
        <button type="button" className={btnClass(primary ? 'primary' : 'secondary', primary ? 'md' : 'sm')}>
          <IntegrationLogo id="meta" size={16} className="rounded-[4px] shadow-none ring-0" />
          {current ? 'Change page' : 'Track their ads'}
        </button>
      }
    >
      {(close) => (
        <div className="flex flex-col gap-4">
          <form onSubmit={(e) => { e.preventDefault(); search(); }} className="flex gap-2">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Brand name, or their Ad Library link" autoFocus aria-label="Brand name or Ad Library link" />
            <button type="submit" disabled={searching} className={btnClass('primary', 'md', 'shrink-0')}>
              {searching ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}Find
            </button>
          </form>
          {searching && <p className="text-[12.5px] text-ink-3">Searching the Ad Library. This takes 10 to 20 seconds…</p>}
          {error && <p className="rounded-lg bg-warning-bg px-3 py-2 text-[12.5px] text-warning-text">{error}</p>}
          {choices && (
            <ul className="flex flex-col gap-2">
              {choices.map((c) => (
                <li key={c.pageId} className="flex items-center gap-3 rounded-xl p-3 ring-1 ring-line">
                  {c.picture
                    ? <img src={c.picture} alt="" className="size-10 shrink-0 rounded-full object-cover ring-1 ring-line" referrerPolicy="no-referrer" />
                    : <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-[14px] font-semibold">{c.pageName[0]}</span>}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-semibold">{c.pageName}</p>
                    <p className="text-[12px] text-ink-3">
                      {c.ads.toLocaleString('en-IN')} active ad{c.ads === 1 ? '' : 's'} found{c.likes ? ` · ${c.likes.toLocaleString('en-IN')} followers` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!!saving}
                    onClick={async () => {
                      setSaving(c.pageId);
                      const r = await setMetaPage(id, { pageId: c.pageId, pageName: c.pageName, picture: c.picture });
                      setSaving(null);
                      if (r.ok) { toast(r.message ?? 'Saved'); close(); router.refresh(); } else toast.error(r.error);
                    }}
                    className={btnClass('secondary', 'sm', 'shrink-0')}
                  >
                    {saving === c.pageId ? <Loader2 className="size-3.5 animate-spin" /> : null}Track this page
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[12px] leading-relaxed text-ink-3">
            Not listed? Open their page in the <a href="https://www.facebook.com/ads/library/" target="_blank" rel="noreferrer" className="font-medium text-ink hover:underline">Ad Library</a>, click “See all ads” on their page, and paste that link here.
          </p>
        </div>
      )}
    </Dialog>
  );
}
