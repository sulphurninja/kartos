'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Menu, Search, X } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { GROUPS, locate } from '@/lib/nav';
import { SchemeToggle } from '@/components/ThemeControls';
import { CommandBar } from './CommandBar';
import { cx } from '@/components/ui/kit';

/**
 * Slim top bar: breadcrumb on the left, search and the agent on the right.
 * ⌘K opens the command bar from anywhere; ⌘J goes straight to the agent.
 */
export function Topbar({ storeName, live }: { storeName?: string; live: boolean }) {
  const pathname = usePathname();
  const { group, view } = locate(pathname);
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => !o); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); window.location.assign('/app/agent'); }
      const t = e.target as HTMLElement | null;
      if (e.key === '/' && !t?.closest('input, textarea, select, [contenteditable="true"]')) { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => setMobile(false), [pathname]);

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-line bg-canvas/85 backdrop-blur-xl backdrop-saturate-150">
        <div className="flex h-[var(--topbar-h)] items-center gap-3 px-4 lg:px-8">
          <button onClick={() => setMobile(true)} className="grid size-8 place-items-center rounded-lg text-ink-2 hover:bg-surface-2 md:hidden" aria-label="Open menu">
            <Menu className="size-4" />
          </button>
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
            {group && group.id !== 'home' && <span className="hidden text-ink-3 sm:inline">{group.label}</span>}
            {group && group.id !== 'home' && <span className="hidden text-ink-4 sm:inline">›</span>}
            <span className="truncate font-medium">{view?.label ?? 'Home'}</span>
            {storeName && (
              <span className="ml-2 hidden items-center gap-1.5 rounded-full bg-surface px-2 py-0.5 text-[11.5px] text-ink-3 ring-1 ring-line lg:inline-flex">
                <span className={cx('relative size-1.5 rounded-full', live ? 'bg-hit hit-live' : 'bg-ink-4')} />
                {storeName}
              </span>
            )}
          </nav>

          <div className="ml-auto flex items-center gap-1.5">
            <button
              onClick={() => setOpen(true)}
              className="hidden h-8 w-[260px] items-center gap-2 rounded-lg bg-surface px-2.5 text-left text-[12.5px] text-ink-3 shadow-[var(--shadow-sm)] ring-1 ring-line transition-colors hover:ring-line-strong sm:flex"
            >
              <Search className="size-3.5" />
              <span className="flex-1">Search or jump to…</span>
              <kbd className="rounded-[5px] bg-sunken px-1.5 py-px font-mono text-[10.5px] ring-1 ring-line">⌘K</kbd>
            </button>
            <button onClick={() => setOpen(true)} aria-label="Search" className="grid size-8 place-items-center rounded-lg text-ink-2 hover:bg-surface-2 sm:hidden">
              <Search className="size-4" />
            </button>
            <Link
              href="/app/agent"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-2.5 text-[12.5px] font-medium text-canvas transition-opacity hover:opacity-90"
              title="Ask the agent  ⌘J"
            >
              <G.Spark className="size-3.5" />
              <span className="hidden sm:inline">Ask agent</span>
            </Link>
            <SchemeToggle />
          </div>
        </div>
      </header>

      {mobile && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal aria-label="Menu">
          <button aria-label="Close" className="palette-scrim absolute inset-0 bg-ink/30" onClick={() => setMobile(false)} />
          <div className="no-scrollbar drawer-in absolute inset-y-0 left-0 w-[280px] overflow-y-auto bg-surface-2 p-3 shadow-pop">
            <button onClick={() => setMobile(false)} className="mb-2 ml-auto grid size-8 place-items-center rounded-lg hover:bg-surface-2" aria-label="Close menu"><X className="size-4" /></button>
            {GROUPS.map((g) => (
              <div key={g.id} className="mb-3">
                <p className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-4">{g.label}</p>
                {g.views.map((v) => (
                  <Link key={v.href} href={v.href} className={cx('flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13.5px]', view?.href === v.href ? 'nav-on font-semibold text-ink' : 'text-ink-2')}>
                    <v.icon className="size-[17px]" /> {v.label}
                  </Link>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
      <CommandBar open={open} onClose={() => setOpen(false)} />
    </>
  );
}
