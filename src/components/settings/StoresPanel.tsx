'use client';

import { BRAND } from '@/lib/brand';
import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { formatCount } from '@/lib/format';
import { btnClass, inputClass } from '@/components/ui/forms';
import { toast } from '@/components/ui/toast';
import { Skeleton, Status, cx } from '@/components/ui/kit';

interface StoreRow {
  shop: string;
  name?: string;
  currency?: string;
  sync: { status: 'idle' | 'running' | 'importing' | 'done' | 'failed'; ordersImported: number; finishedAt?: string; error?: string };
}

const STATUS: Record<StoreRow['sync']['status'], { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'brand'; live?: boolean }> = {
  idle: { label: 'Waiting to import', tone: 'neutral' },
  running: { label: 'Shopify is exporting your history', tone: 'brand', live: true },
  importing: { label: 'Importing orders', tone: 'brand', live: true },
  done: { label: 'Up to date', tone: 'success' },
  failed: { label: 'Import failed', tone: 'danger' },
};

/** Connected stores with live import progress, plus the connect form. */
export function StoresPanel({ configured, canManage }: { configured: boolean; canManage: boolean }) {
  const [stores, setStores] = useState<StoreRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/shopify/stores', { cache: 'no-store' });
    if (res.ok) setStores((await res.json()).stores);
    else setStores([]);
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Poll only while something is importing.
  const active = stores?.some((s) => STATUS[s.sync.status].live);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [active, load]);

  const resync = async (shop: string) => {
    setBusy(shop);
    const res = await fetch('/api/shopify/stores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shop }) });
    setBusy(null);
    if (res.ok) toast('Re-import started');
    else toast.error(res.status === 409 ? 'An import is already running.' : 'Could not start the import. Try again.');
    void load();
  };

  return (
    <div className="flex flex-col gap-3">
      {stores === null && <Skeleton className="h-[62px]" />}
      {stores?.map((s) => {
        const st = STATUS[s.sync.status];
        return (
          <div key={s.shop} className="flex flex-wrap items-center gap-4 rounded-xl bg-surface px-4 py-3.5 ring-1 ring-line">
            <ShopifyGlyph />
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-semibold">{s.name ?? s.shop}</p>
              <p className="font-mono text-[12px] text-ink-3">{s.shop}{s.currency ? ` · ${s.currency}` : ''}</p>
            </div>
            <div className="text-right">
              <Status tone={st.tone} live={st.live}>{st.label}</Status>
              <p className="num mt-0.5 text-[12px] text-ink-3">
                {s.sync.status === 'failed' ? s.sync.error?.slice(0, 80) : `${formatCount(s.sync.ordersImported)} orders imported`}
              </p>
            </div>
            {canManage && (
              <button type="button" onClick={() => resync(s.shop)} disabled={busy === s.shop || st.live} className={btnClass('secondary', 'md')}>
                {busy === s.shop ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                Re-import
              </button>
            )}
          </div>
        );
      })}

      {!canManage ? (
        stores?.length === 0 && <p className="text-[13px] text-ink-3">No store connected. Ask a workspace admin to connect Shopify.</p>
      ) : configured ? (
        <form action="/api/shopify/install" method="get" className="flex flex-wrap items-center gap-2">
          <div className={cx(inputClass, 'flex min-w-[280px] flex-1 items-center gap-1 pr-0 focus-within:ring-2 focus-within:ring-brand')}>
            <input name="shop" placeholder="your-store" required autoComplete="off" pattern="[a-zA-Z0-9][a-zA-Z0-9-]*(\.myshopify\.com)?" className="h-full flex-1 bg-transparent outline-none placeholder:text-ink-4" />
            <span className="pr-3 font-mono text-[12.5px] text-ink-3">.myshopify.com</span>
          </div>
          <button className={btnClass('primary', 'lg')}>{stores?.length ? 'Connect another store' : 'Connect Shopify'}</button>
        </form>
      ) : (
        <p className="rounded-xl bg-warning-bg px-4 py-3 text-[13px] text-warning-text">
          Shopify isn’t configured on this server. Add SHOPIFY_API_KEY and SHOPIFY_API_SECRET from the {BRAND.name} app in your Shopify Partner dashboard.
        </p>
      )}
    </div>
  );
}

function ShopifyGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="size-8 shrink-0" aria-hidden>
      <rect width="24" height="24" rx="7" fill="#95BF47" />
      <path d="M15.6 6.3c-.1 0-1.4-.1-1.4-.1s-.9-.9-1-1v13.6l4.4-1.1-1.9-11.3c0-.1 0-.1-.1-.1Z" fill="#5E8E3E" />
      <path d="M13.2 5.2c0 0-.2 0-.4.1-.2-.7-.7-1.4-1.6-1.4h-.1c-.3-.3-.6-.5-.9-.5-2.1 0-3.1 2.6-3.4 4l-1.5.5c-.5.1-.5.2-.5.6L3.6 17.6l9.6 1.8V5.2Zm-2.2.7-1.7.5c.3-1.2.9-1.8 1.4-2 .1.3.3.8.3 1.5Zm-.8-1.8c.1 0 .2 0 .3.1-.7.3-1.4 1.1-1.7 2.6l-1.3.4c.4-1.2 1.2-3.1 2.7-3.1Z" fill="#fff" />
    </svg>
  );
}
